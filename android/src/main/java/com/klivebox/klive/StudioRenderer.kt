package com.klivebox.klive

import android.content.Context
import android.graphics.SurfaceTexture
import android.opengl.*
import android.opengl.EGL14.*
import android.opengl.GLES20.*
import android.opengl.GLES11Ext.GL_TEXTURE_EXTERNAL_OES
import android.os.*
import android.view.Surface
import org.json.JSONObject

// EGL, 카메라, 비트맵은 같은 스레드에서만 갱신한다.
class StudioRenderer(private val context:Context,private val target:Surface,private val catalog:JSONObject,
                     private val images:Images,private val error:(String,Boolean)->Unit){
    private val thread=HandlerThread("K-LIVE GL").apply{start()}
    private val handler=Handler(thread.looper)
    private val display=eglGetDisplay(EGL_DEFAULT_DISPLAY)
    private var egl=EGL_NO_CONTEXT
    private var surface=EGL_NO_SURFACE
    private val ids=IntArray(2)
    private val matrix=FloatArray(16)
    private var feed:CameraFeed?=null
    private var input:SurfaceTexture?=null
    private var filter:VideoFilter?=null
    private val tracking=FaceWorker(context){error("얼굴 인식을 사용할 수 없어 원본으로 표시합니다.",false)}
    private var overlay:Overlay?=null
    private var scene:JSONObject?=null
    private var revision=-1
    private var active=false
    private var last=0L
    private var clockDelta=0L
    @Volatile var mirrored=true
    @Volatile var slow=false
    @Volatile var original=false
    @Volatile var covered=false
    @Volatile var ready=false
    @Volatile var applied=-1
    @Volatile var lastFrame=0L
    @Volatile private var closed=false

    private fun guard(action:()->Unit){
        if(closed)return
        try{action()}catch(_:Exception){error("카메라 합성에 실패했습니다. 권한과 기기 상태를 확인하세요.",true)}
    }
    fun start(front:Boolean)=handler.post{guard{
        check(eglInitialize(display,null,0,null,0))
        val configs=arrayOfNulls<EGLConfig>(1)
        val keys=intArrayOf(EGL_RED_SIZE,8,EGL_GREEN_SIZE,8,EGL_BLUE_SIZE,8,EGL_ALPHA_SIZE,8,EGL_RENDERABLE_TYPE,EGL_OPENGL_ES2_BIT,
            EGL_SURFACE_TYPE,EGL_WINDOW_BIT,0x3142,1,EGL_NONE)
        check(eglChooseConfig(display,keys,0,configs,0,1,IntArray(1),0))
        egl=eglCreateContext(display,configs[0],EGL_NO_CONTEXT,intArrayOf(EGL_CONTEXT_CLIENT_VERSION,2,EGL_NONE),0)
        surface=eglCreateWindowSurface(display,configs[0],target,intArrayOf(EGL_NONE),0)
        check(eglMakeCurrent(display,surface,surface,egl))
        filter=LocalFilter()
        glGenTextures(2,ids,0)
        for((i,type) in listOf(GL_TEXTURE_EXTERNAL_OES,GL_TEXTURE_2D).withIndex()){
            glActiveTexture(GL_TEXTURE0+i);glBindTexture(type,ids[i])
            glTexParameteri(type,GL_TEXTURE_MIN_FILTER,GL_LINEAR);glTexParameteri(type,GL_TEXTURE_MAG_FILTER,GL_LINEAR)
            glTexParameteri(type,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);glTexParameteri(type,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE)
        }
        overlay=Overlay(images,catalog)
        GLUtils.texImage2D(GL_TEXTURE_2D,0,overlay!!.bitmap,0)
        val texture=SurfaceTexture(ids[0]);input=texture
        texture.setOnFrameAvailableListener({guard{frame(it)}},handler)
        feed=CameraFeed(context,handler,texture){error("카메라를 열 수 없습니다. 다른 카메라 앱을 닫아 주세요.",true)}
        feed!!.open(front)
    }}
    fun controls(zoom:Float,ev:Float,switch:Boolean?=null)=handler.post{guard{
        feed?.let{it.zoom=zoom;it.ev=ev;if(switch==null)it.update() else it.open(switch)}
    }}
    fun design(data:JSONObject,version:Int,delta:Long,readyImages:Map<String,android.graphics.Bitmap>)=handler.post{
        if(closed)return@post
        images.activate(readyImages)
        scene=data;revision=version;clockDelta=delta;last=0
        active=data.optInt("face")!=0||data.optInt("filter")!=0&&data.optBoolean("protect")||
            data.optInt("beautyStrength",100)>0&&data.getJSONObject("beauty").let{obj->obj.keys().asSequence().any{obj.optDouble(it)!=0.0}}
    }
    fun sales(data:JSONObject)=handler.post{guard{
        scene?.let{overlay?.receive(it,data,System.currentTimeMillis()+clockDelta)}
    }}
    private fun frame(tex:SurfaceTexture){
        tex.updateTexImage()
        tex.getTransformMatrix(matrix)
        val now=SystemClock.elapsedRealtime()
        val camera=feed?:return
        val effects=overlay?:return
        val pipeline=filter?:return
        val frame=Frame(ids[0],ids[1],matrix,camera.rotation,mirrored,camera.aspect)
        val cover=covered
        val config=if(original||cover)null else scene
        val track=active&&config!=null
        if(track)tracking.capture(slow){bytes->
            glViewport(0,0,180,320);pipeline.draw(frame,null,null,true)
            glReadPixels(0,0,180,320,GL_RGBA,GL_UNSIGNED_BYTE,bytes)
        }
        val face=if(track)tracking.latest() else null
        if(now-last>=(if(slow)100 else 45)||last==0L||cover!=wasCovered){
            effects.render(config,face,slow,System.currentTimeMillis()+clockDelta,cover)
            glActiveTexture(GL_TEXTURE1);glBindTexture(GL_TEXTURE_2D,ids[1])
            GLUtils.texSubImage2D(GL_TEXTURE_2D,0,0,0,effects.bitmap)
            last=now
        }
        glViewport(0,0,720,1280)
        pipeline.draw(frame,config,face,false)
        EGLExt.eglPresentationTimeANDROID(display,surface,System.nanoTime())
        check(eglSwapBuffers(display,surface))
        lastFrame=now;ready=true;wasCovered=cover;applied=if(config==null)-1 else revision
    }
    @Volatile var wasCovered=false
    fun close(done:()->Unit){
        closed=true
        handler.post{
            try{
                feed?.close();input?.release();tracking.close()
                overlay?.close();filter?.close()
                eglMakeCurrent(display,EGL_NO_SURFACE,EGL_NO_SURFACE,EGL_NO_CONTEXT)
                if(surface!=EGL_NO_SURFACE)eglDestroySurface(display,surface)
                if(egl!=EGL_NO_CONTEXT)eglDestroyContext(display,egl)
                eglReleaseThread();eglTerminate(display)
            }finally{thread.quitSafely();Handler(Looper.getMainLooper()).post(done)}
        }
    }
}
