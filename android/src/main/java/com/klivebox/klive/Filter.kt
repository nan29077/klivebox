package com.klivebox.klive

import android.opengl.GLES20.*
import androidx.core.graphics.toColorInt
import android.opengl.GLES11Ext.GL_TEXTURE_EXTERNAL_OES
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.json.JSONObject

interface VideoFilter:AutoCloseable {
    fun draw(frame:Frame,scene:JSONObject?,face:Face?,analysis:Boolean)
}
data class Frame(val camera:Int,val overlay:Int,val matrix:FloatArray,val rotation:Int,val mirror:Boolean,val aspect:Float)

private const val vertex="""
attribute vec2 pos;
varying vec2 uv;
uniform float mode;
void main(){ gl_Position=vec4(pos,0.,1.);uv=vec2(pos.x,mode>0.?pos.y:-pos.y)*.5+.5; }
"""
private const val fragment="""
#extension GL_OES_EGL_image_external : require
precision highp float;
uniform samplerExternalOES video;
uniform sampler2D graphic;
uniform mat4 matrix;
uniform vec4 adjust,oval,eyes,skin,shape,details;
uniform vec4 axis,lips,profile,fine,rouge,lipstick;
uniform vec3 tint;
uniform float mode;
varying vec2 uv;
vec3 sampleVideo(vec2 p){
    p=(p-.5)*adjust.zw+.5;
    if(adjust.y>0.)p.x=1.-p.x;
    if(adjust.x==90.)p=vec2(p.y,1.-p.x);
    else if(adjust.x==270.)p=vec2(1.-p.y,p.x);
    else if(adjust.x==180.)p=1.-p;
    return texture2D(video,(matrix*vec4(p.x,1.-p.y,0.,1.)).xy).rgb;
}
float spot(vec2 d,vec2 radius){return 1.-smoothstep(.1,1.,length(d/radius));}
void main(){
    if(mode>0.){gl_FragColor=vec4(sampleVideo(uv),1.);return;}
    vec2 pixels=vec2(720.,1280.);
    vec2 size=max(oval.zw*pixels,vec2(1.));
    mat2 local=mat2(axis.x,-axis.y,axis.y,axis.x);
    mat2 world=mat2(axis.x,axis.y,-axis.y,axis.x);
    vec2 q=(local*((uv-oval.xy)*pixels))/size;
    float weight=oval.z>0.?1.-smoothstep(.36,.52,length(q)):0.;
    vec2 eye=vec2(q.x<(eyes.x+eyes.y)*.5?eyes.x:eyes.y,eyes.z);
    vec2 delta=q-eye;
    float openEye=q.x<(eyes.x+eyes.y)*.5?axis.z:axis.w;
    vec2 nose=q-profile.xy;
    vec2 offset=vec2(q.x*(.12*shape.w+.16*shape.x*smoothstep(0.,.28,q.y)),0.);
    offset-=delta*.26*shape.y*spot(delta,vec2(.21,.14));
    offset.x+=nose.x*.18*fine.w*spot(nose,vec2(.14,.21));
    vec2 p=uv+(world*(offset*size))/pixels*weight;
    vec3 c=sampleVideo(p);
    if(weight>0.){
        vec2 mouth=q-lips.xy;
        float opening=profile.z>.004?spot(mouth,vec2(lips.z*.85,profile.z*1.2)):0.;
        float lip=(1.-smoothstep(.6,1.1,length(mouth/lips.zw)))*(1.-opening);
        float iris=spot(delta,vec2(.135,.064))*openEye;
        float mask=weight*(1.-spot(delta,vec2(.17,.085)))*(1.-spot(mouth,lips.zw*1.3));
        if(skin.x+fine.x>0.){
            vec2 d=(vec2(1.65)+fine.x*1.8)/pixels;
            vec3 blur=.25*(sampleVideo(p+d)+sampleVideo(p-d)+sampleVideo(p+vec2(-d.x,d.y))+sampleVideo(p+vec2(d.x,-d.y)));
            float diff=distance(c,blur);
            float blemish=fine.x*smoothstep(.018,.105,diff);
            c=mix(c,blur,mask*min(.95,skin.x+blemish)*(1.-smoothstep(.09,.28,diff)));
        }
        float cheeks=spot(vec2(abs(q.x)-.25,q.y-.12+profile.w*.11),vec2(.21,.14));
        float under=spot(delta-vec2(0.,.085),vec2(.15,.07));
        float contour=smoothstep(.21,.45,abs(q.x))*smoothstep(-.2,.2,q.y);
        float glow=spot(nose+vec2(0.,.08),vec2(.048,.16));
        float lum=dot(c,vec3(.299,.587,.114));
        c+=mask*(.17*skin.y+.1*skin.z*vec3(1.,.24,-.65)+.15*details.x*under+
            .2*details.y*c*c-.19*fine.z*contour+.13*fine.w*glow+.34*rouge.w*(c-lum));
        c=mix(c,rouge.rgb*(.48+lum*.69),.46*mask*skin.w*cheeks);
        c+=weight*iris*fine.y*(.22+.24*(c-.5));
        c=mix(c,lipstick.rgb*(.5+lum*.76),.64*weight*shape.z*lip);
        c+=.32*lipstick.w*weight*lip*spot(mouth-vec2(0.,lips.w*.55),vec2(lips.z*.62,lips.w*.39));
    }
    vec3 col=(c-.5)*details.z+.5+tint;
    if(details.z<0.)col=vec3(dot(c,vec3(.299,.587,.114)));
    c=mix(c,col,details.w<0.?-details.w*weight:details.w);
    vec4 g=texture2D(graphic,uv);
    gl_FragColor=vec4(g.rgb+clamp(c,0.,1.)*(1.-g.a),1.);
}
"""
class LocalFilter:VideoFilter{
    private val program=glCreateProgram()
    private val quad=ByteBuffer.allocateDirect(32).order(ByteOrder.nativeOrder()).asFloatBuffer().apply{
        put(floatArrayOf(-1f,-1f,1f,-1f,-1f,1f,1f,1f));position(0)
    }
    private val uniforms=mutableMapOf<String,Int>()
    private fun slot(name:String)=uniforms.getOrPut(name){glGetUniformLocation(program,name)}
    init{
        val check=IntArray(1)
        for((type,src) in listOf(GL_VERTEX_SHADER to vertex, GL_FRAGMENT_SHADER to fragment)){
            val shader=glCreateShader(type)
            glShaderSource(shader,src);glCompileShader(shader)
            glGetShaderiv(shader,GL_COMPILE_STATUS,check,0);check(check[0]==GL_TRUE)
            glAttachShader(program,shader);glDeleteShader(shader)
        }
        glLinkProgram(program);glGetProgramiv(program,GL_LINK_STATUS,check,0);check(check[0]==GL_TRUE)
        glUseProgram(program)
        val pos=glGetAttribLocation(program,"pos")
        glEnableVertexAttribArray(pos);glVertexAttribPointer(pos,2,GL_FLOAT,false,0,quad)
        glUniform1i(slot("video"),0);glUniform1i(slot("graphic"),1)
    }
    override fun draw(frame:Frame,scene:JSONObject?,face:Face?,analysis:Boolean){
        glActiveTexture(GL_TEXTURE0);glBindTexture(GL_TEXTURE_EXTERNAL_OES,frame.camera)
        glActiveTexture(GL_TEXTURE1);glBindTexture(GL_TEXTURE_2D,frame.overlay)
        glUniformMatrix4fv(slot("matrix"),1,false,frame.matrix,0)
        glUniform1f(slot("mode"),if(analysis)1f else 0f)
        val ratio=.5625f/frame.aspect
        glUniform4f(slot("adjust"),frame.rotation.toFloat(),if(frame.mirror)1f else 0f,minOf(1f,ratio),minOf(1f,1f/ratio))
        if(!analysis){
            val b=scene?.optJSONObject("beauty")
            val amount=(scene?.optDouble("beautyStrength",100.0)?:100.0).toFloat()/100
            fun v(k:String)=(b?.optDouble(k,0.0)?:0.0).toFloat()/100*amount
            fun makeup(name:String,key:String,default:String,amount:Float){
                val rgb=(scene?.optString(key,default)?:default).toColorInt()
                glUniform4f(slot(name),((rgb shr 16) and 255)/255f,((rgb shr 8) and 255)/255f,(rgb and 255)/255f,amount)
            }
            glUniform4f(slot("fine"),v("blemish"),v("iris"),v("contour"),v("nose"))
            makeup("rouge","blushColor","#ff7892",v("vitality"))
            makeup("lipstick","lipColor","#eb415d",v("lipGloss"))
            if(face==null)glUniform4f(slot("oval"),0f,0f,0f,0f)
            else{
                glUniform4f(slot("oval"),face.x,face.y,face.w,face.h)
                glUniform4f(slot("eyes"),face.left,face.right,face.eyes,0f)
                glUniform4f(slot("axis"),kotlin.math.cos(face.angle),kotlin.math.sin(face.angle),face.leftOpen,face.rightOpen)
                glUniform4f(slot("lips"),face.mouthX,face.lips,face.mouthW,face.mouthH)
                glUniform4f(slot("profile"),face.noseX,face.noseY,face.gap,v("cheekLift"))
            }
            glUniform4f(slot("skin"),v("smooth"),v("light"),v("tone"),v("blush"))
            glUniform4f(slot("shape"),v("jaw"),v("eye"),v("lip"),v("width"))
            val t=tones[scene?.optInt("filter")?:0]
            val strength=(scene?.optInt("intensity")?:0)/100f
            glUniform4f(slot("details"),v("shadow"),v("glow"),t[0]/100f,if(scene?.optBoolean("protect")==true)-strength else strength)
            glUniform3f(slot("tint"),t[1]/100f,t[2]/100f,t[3]/100f)
        }
        glDrawArrays(GL_TRIANGLE_STRIP,0,4)
    }
    override fun close(){glDeleteProgram(program)}
    companion object{
        private val tones=arrayOf(intArrayOf(100,0,0,0),intArrayOf(120,0,0,0),intArrayOf(83,2,2,2),intArrayOf(105,8,7,6),
            intArrayOf(82,10,9,9),intArrayOf(90,10,8,4),intArrayOf(103,11,5,2),intArrayOf(97,10,1,5),intArrayOf(101,8,3,-4),
            intArrayOf(111,10,9,1),intArrayOf(108,14,5,-9),intArrayOf(110,0,5,9),intArrayOf(97,-2,9,6),intArrayOf(100,-4,1,12),
            intArrayOf(115,2,1,0),intArrayOf(113,-1,0,3),intArrayOf(96,8,8,9),intArrayOf(81,7,2,-4),intArrayOf(106,4,-2,-5),
            intArrayOf(88,9,2,-8),intArrayOf(-1,0,0,0))
    }
}
