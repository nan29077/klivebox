package com.klivebox.klive

import android.graphics.*
import android.icu.text.BreakIterator
import androidx.core.graphics.toColorInt
import androidx.core.graphics.withClip
import org.json.JSONObject
import java.util.Locale
import kotlin.math.*

private val families=arrayOf("sans-serif","serif","monospace","sans-serif-light","sans-serif-black")
private fun JSONObject.ink(key:String,fallback:String="color2")=optString(key,optString(fallback)).toColorInt()
private data class Glyph(val value:String,val offset:Float,val index:Int,val accent:Boolean)
private data class Row(val glyphs:List<Glyph>,val width:Float)
private data class Layout(val size:Float,val lines:List<Row>,val count:Int,val labelWidth:Float,val padding:Float,val spacing:Float)
private data class Cached(val layer:JSONObject,val text:String,val layout:Layout)

class Typography {
    private val p=Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG)
    private val cache=android.util.LruCache<String,Cached>(40)
    private val iterator=BreakIterator.getCharacterInstance(Locale.KOREAN)

    // 글자를 표시하기 전에 완성된 문구 전체를 배치해 타자기 효과의 중심이 흔들리지 않게 한다.
    private fun layout(l:JSONObject,text:String,w:Float,h:Float,label:String,flow:Boolean):Layout{
        val id=l.getString("id")
        cache.get(id)?.let{if(it.layer===l&&it.text==text)return it.layout}
        val size=l.num("size")
        p.textSize=size
        val lw=if(label.isBlank())0f else min(w*.5f,p.measureText(label)+32)
        val pad=min(l.num("pad"),min(w,h)/4)
        val width=max(1f,w-lw-2*pad)
        val spacing=l.num("spacing")
        val vertical=l.optBoolean("vertical")
        val wrap=l.optBoolean("wrap")&&!flow
        val word=l.optString("highlight")
        val highlighted=BooleanArray(text.length)
        if(word.isNotBlank()){
            var i=text.indexOf(word)
            while(i>=0){highlighted.fill(true,i,i+word.length);i=text.indexOf(word,i+word.length)}
        }
        val lines=mutableListOf<Row>()
        var row=mutableListOf<Glyph>()
        var x=0f;var count=0
        fun newline(){
            lines.add(Row(row,if(row.isEmpty())0f else x-spacing))
            x=0f;row=mutableListOf()
        }
        iterator.setText(text)
        var from=iterator.first()
        while(true){
            val to=iterator.next()
            if(to==BreakIterator.DONE)break
            val value=text.substring(from,to)
            if(value.contains('\n'))newline()
            else{
                val advance=p.measureText(value)
                if(row.isNotEmpty()&&(vertical||wrap&&x+advance>width))newline()
                row.add(Glyph(value,x,count++,highlighted[from]))
                x+=advance+spacing
            }
            from=to
        }
        newline()
        val scale=if(!l.optBoolean("fit",true))1f else minOf(1f,max(1f,h-pad*2)/(size*lines.size*l.num("leading")),
            if(flow)1f else width/max(1f,lines.maxOf{it.width}))
        val result=Layout(size*scale,lines,count,lw,pad,spacing*scale)
        cache.put(id,Cached(l,text,result))
        return result
    }

    fun draw(c:Canvas,l:JSONObject,text:String,w:Float,h:Float,v:Float){
        p.reset();p.isAntiAlias=true;p.isSubpixelText=true
        p.typeface=Typeface.create(families[l.optInt("font")],(if(l.optBoolean("bold"))1 else 0)+(if(l.optBoolean("italic"))2 else 0))
        val motion=l.optInt("motion")
        val flow=motion==1||motion==2
        val label=if(l.optString("kind")=="banner")l.optString("label") else ""
        val area=if(l.optString("kind")=="effect")h*.24f else h
        val layout=layout(l,text,w,area,label,flow)
        val (size,lines,count,lw,pad,spacing)=layout
        val scale=size/l.num("size")
        val width=w-lw-2*pad
        val step=size*l.num("leading")
        val top=h-area+when(l.optString("valign")){"top"->pad;"bottom"->area-pad-step*lines.size;else->(area-step*lines.size)/2}
        p.textSize=size;p.letterSpacing=spacing/size
        p.isUnderlineText=l.optBoolean("underline");p.isStrikeThruText=l.optBoolean("strike")
        p.strokeJoin=Paint.Join.ROUND
        val color=if(motion==19)Color.HSVToColor(floatArrayOf(v*360,.56f,1f)) else l.ink("color")
        val accent=l.ink("color2")
        val special=l.ink("accent")
        val border=l.ink("line")
        val depth=l.optInt("depth")
        val side=l.ink("depthColor","line")
        val first=l.num("outline");val second=l.num("outline2")
        val blur=l.num("shadow")
        val neon=l.optBoolean("shine")
        val shade=(l.ink("shade","line") and 0xffffff) or ((l.num("shadeAlpha",85.0)*2.55f).roundToInt() shl 24)
        val alpha=(l.num("textAlpha",100.0)*2.55f).roundToInt()
        c.withClip(lw,0f,w,h) {
            for((i,row) in lines.withIndex()){
                val len=max(1f,row.width*scale)
                val x=lw+pad+if(flow)width-(width+len)*(if(motion==1)v else 1-v) else when(l.optString("align")){"left"->0f;"right"->width-len;else->(width-len)/2}
                val cy=top+step*(i+.5f)
                val y=cy-(p.ascent()+p.descent())/2
                val gradient=when{
                    motion==17->{
                        val center=x+len*(v*1.5f-.25f)
                        LinearGradient(center-.25f*len,0f,center+.25f*len,0f,intArrayOf(color,accent,Color.WHITE,accent,color),null,Shader.TileMode.CLAMP)
                    }
                    l.optBoolean("gradient")->{
                        val r=Math.toRadians(l.num("gradientAngle").toDouble())
                        val dx=cos(r).toFloat();val dy=sin(r).toFloat()
                        val d=(abs(dx)*len+abs(dy)*size)/2
                        LinearGradient(x+len/2-dx*d,cy-dy*d,x+len/2+dx*d,cy+dy*d,color,accent,Shader.TileMode.CLAMP)
                    }
                    else->null
                }
                fun drawRun(value:String,left:Float,base:Float,highlight:Boolean,opacity:Float=1f){
                    if(value.isEmpty()||opacity<=0)return
                    val a=(opacity*alpha).roundToInt()
                    fun fill(ink:Int){p.color=ink;p.alpha=a}
                    p.shader=null;p.style=Paint.Style.FILL
                    if(blur>0||neon){
                        fill(color)
                        if(blur>0){p.setShadowLayer(blur,l.num("dx"),l.num("dy"),shade);c.drawText(value,left,base,p)}
                        if(neon){p.setShadowLayer(l.num("neon",14.0),0f,0f,accent);c.drawText(value,left,base,p)}
                        p.clearShadowLayer()
                    }
                    if(depth>0){
                        fill(side)
                        for(j in depth downTo 1)c.drawText(value,left+j*.62f,base+j,p)
                    }
                    p.style=Paint.Style.STROKE
                    if(second>0){p.strokeWidth=(first+second)*2;fill(accent);c.drawText(value,left,base,p)}
                    if(first>0){p.strokeWidth=first*2;fill(border);c.drawText(value,left,base,p)}
                    p.style=Paint.Style.FILL;fill(if(highlight)special else color)
                    p.shader=if(highlight)null else gradient
                    c.drawText(value,left,base,p)
                }
                val run=StringBuilder()
                var left=0f;var marked=false
                for(g in row.glyphs){
                    val pos=x+g.offset*scale
                    if(motion==10&&g.index>=floor(count*min(1f,v*1.6f)).toInt())break
                    if(motion==11||motion==18){
                        val f=if(motion==11)((v*1.45f*count-g.index)).coerceIn(0f,1f) else 1f
                        val delta=if(motion==11)(1-f)*size*.6f else sin(v*6.283185f+g.index*.62f)*size*l.num("distance")/100
                        drawRun(g.value,pos,y+delta,g.accent,f)
                    }else{
                        if(marked!=g.accent){drawRun(run.toString(),left,y,marked);run.clear()}
                        if(run.isEmpty()){left=pos;marked=g.accent}
                        run.append(g.value)
                    }
                }
                drawRun(run.toString(),left,y,marked)
            }
        }
        if(lw>0){
            p.reset();p.isAntiAlias=true;p.color=l.ink("bg2");c.drawRect(0f,0f,lw,h,p)
            p.textSize=size;p.color=Color.WHITE;p.textAlign=Paint.Align.CENTER
            p.textSize*=min(1f,(lw*.88f)/max(1f,p.measureText(label)))
            c.drawText(label,lw/2,h/2-(p.ascent()+p.descent())/2,p)
        }
    }
}
