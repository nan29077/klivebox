package com.klivebox.klive

import android.graphics.*
import android.media.ToneGenerator
import android.media.AudioManager
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.Date
import kotlin.math.*

private fun JSONObject.color(name:String)=Color.parseColor(getString(name))
private const val TAU=6.2831853f
private val fontNames=arrayOf("sans-serif","serif","monospace","sans-serif-light","sans-serif-black")
class Overlay(private val images:Images,private val catalog:JSONObject):AutoCloseable{
    val bitmap=Bitmap.createBitmap(720,1280,Bitmap.Config.ARGB_8888)
    private val c=Canvas(bitmap)
    private val p=Paint()
    private val clock=SimpleDateFormat("HH:mm:ss",Locale.KOREA)
    private val queue=ArrayDeque<Alert>()
    private var current:Alert?=null
    private var tone:ToneGenerator?=null
    private var until=0L
    private var stamps=mutableMapOf<String,Long>()
    private var sales:JSONObject?=null
    private var fresh=0L
    private val triggers=Triggers()
    private fun paint(color:Int=Color.WHITE){
        p.reset();p.isAntiAlias=true;p.isFilterBitmap=true;p.color=color
    }
    fun receive(scene:JSONObject,data:JSONObject,now:Long){
        sales=data;fresh=now
        queue.addAll(triggers.update(scene,data,now))
        if(queue.size>7){queue.clear();queue.add(Alert("새 주문이 도착했습니다 · 감사합니다!"))}
    }
    fun render(scene:JSONObject?,face:Face?,slow:Boolean,now:Long,covered:Boolean){
        bitmap.eraseColor(if(covered)Color.rgb(13,32,64) else Color.TRANSPARENT)
        if(covered){
            paint();p.textSize=44f;p.textAlign=Paint.Align.CENTER
            c.drawText("K-LIVE",360f,640f,p)
            p.textSize=27f;c.drawText("잠시만 기다려 주세요",360f,708f,p)
            queue.clear();current=null;return
        }
        if(scene==null)return
        if(now-fresh>30000)sales=null
        if(face!=null)decoration(face,scene.optInt("face"))
        val next=mutableMapOf<String,Long>()
        for(l in scene.getJSONArray("layers").objects()){
            val id=l.getString("id")
            val start=stamps[id]?:now
            next[id]=start
            val a=phase(l,now-start)?:continue
            c.save()
            try{draw(l,a,slow,now)}finally{c.restore()}
        }
        stamps=next
        if(scene.optString("purchase")!="app"){
            queue.removeAll{it.image.isNotEmpty()}
            if(current?.image?.isNotEmpty()==true)current=null
        }
        if(now>=until){
            current=queue.removeFirstOrNull()
            if(current!=null){
                until=now+scene.optInt("seconds")*1000
                if(scene.optBoolean("sound"))runCatching{
                    if(tone==null)tone=ToneGenerator(AudioManager.STREAM_MUSIC,35)
                    tone?.startTone(ToneGenerator.TONE_PROP_ACK,170)
                }
            }
        }
        current?.let{alert->
            val y=scene.num("alertY")*12.8f
            paint(0xe6173461.toInt());c.drawRoundRect(38f,y-45,682f,y+45,44f,44f,p)
            images[alert.image]?.let{c.drawBitmap(it,null,RectF(263f,y-230,457f,y-36),p)}
            paint();p.textAlign=Paint.Align.CENTER;p.textSize=35f
            p.textSize*=min(1f,592f/max(1f,p.measureText(alert.message)))
            c.drawText(alert.message,360f,y+11,p)
        }
    }
    private fun decoration(f:Face,index:Int){
        if(index==0||index==49&&!f.smile||index==50&&!f.blink)return
        c.save();c.translate(f.x*720,f.y*1280);c.rotate(f.angle*57.29578f)
        val w=f.w*720;val h=f.h*1280
        val symbol=catalog.getJSONArray("faceArt").getString(index-1)
        paint();p.textAlign=Paint.Align.CENTER;p.textSize=w*.46f
        when(index){
            34->{p.textSize=w*.89f;c.drawText(symbol,0f,(f.eyes-f.y)*1280+w*.29f,p)}
            35,36->{p.textSize=w*.3f;c.drawText(symbol,0f,(f.lips-f.y)*1280,p)}
            37,38,49,50->{p.textSize=w*.19f;for(i in listOf(-1,1))c.drawText(symbol,i*w*.29f,h*.16f,p)}
            in 1..16,22,23,24->{
                val animal=when(index){22->1;23->2;24->4;else->index}
                val shades=intArrayOf(0xfffbcde5.toInt(),0xff937460.toInt(),0xffffcf93.toInt(),0xffce946a.toInt(),0xff30384b.toInt(),0xfff78548.toInt(),0xffefc18f.toInt(),0xffa7acbd.toInt(),0xffffa3b7.toInt(),0xffffaf27.toInt(),0xffda9768.toInt(),0xffffdf52.toInt(),0xff27324e.toInt(),0xff8fd476.toInt(),0xfffff2e5.toInt(),0xffdfedfc.toInt())
                for(i in listOf(-1,1)){
                    c.save();c.translate(w*.32f*i,-h*.39f);c.rotate(18f*i)
                    val height=w*when(animal){1->.54f;3->.33f;else->.22f}
                    paint(shades[animal-1])
                    if(animal in listOf(2,6,10)){
                        c.drawPath(Path().apply{moveTo(-w*.18f,0f);lineTo(0f,-w*.33f);lineTo(w*.18f,0f);close()},p)
                    }else c.drawOval(-w*.15f,-height,w*.15f,w*.1f,p)
                    paint(0xffff9bb2.toInt());c.drawOval(-w*.07f,-height*.74f,w*.07f,0f,p)
                    c.restore()
                }
                if(index<=16){
                    paint(0xff5d3541.toInt());c.drawOval(-w*.065f,h*.05f,w*.065f,h*.12f,p)
                    paint(0x88ff87a3.toInt());for(i in listOf(-1,1))c.drawCircle(i*w*.28f,h*.12f,w*.07f,p)
                }
            }
            else->c.drawText(symbol,0f,-h*.39f,p)
        }
        c.restore()
    }
    private fun draw(l:JSONObject,a:Phase,slow:Boolean,now:Long){
        val w=l.num("w")*7.2f;val h=l.num("h")*12.8f
        val kind=l.getString("kind")
        val product=sales?.optJSONObject("product")
        val motion=l.optInt("motion")
        val time=a.seconds*l.num("speed")
        val v=a.cycle
        val wave=sin(v*TAU)
        val distance=l.num("distance")*7.2f
        var scale=a.scale
        var opacity=l.num("opacity")/100*a.alpha
        c.translate(l.num("x")*7.2f+720*a.offset,l.num("y")*12.8f)
        c.rotate(l.num("angle"))
        when(motion){
            3,4->c.translate(0f,(v-.5f)*distance*(if(motion==3)-2 else 2))
            5->c.translate(wave*distance,0f)
            6,18->c.translate(0f,wave*distance*.3f)
            7->opacity*=.78f+.22f*wave
            8->scale*=1+wave*.09f
            9->c.translate(0f,-abs(wave)*distance*.25f)
            12->scale*=min(1f,v*5)
            13->scale*=max(1f,2-v*5)
            14->opacity*=min(1f,v*4)
            15->c.translate(min(0f,v*4-1f)*720,0f)
            16->c.rotate(sin(v*TAU*4)*4)
            21->c.rotate(360*v)
            22->opacity*=.75f+.25f*cos(v*TAU*2)
        }
        c.scale(scale,scale);c.translate(-w/2,-h/2)
        val alpha=(opacity*255).toInt().coerceIn(0,255)
        val layer=if(alpha<255)c.saveLayerAlpha(0f,0f,w,h,alpha) else c.save()
        try{
            val n=(time/3).toInt()
            val slides=l.getJSONArray("slides")
            val urls=listOf(l.optString("src")).filter{it.isNotEmpty()}+(0 until slides.length()).map{slides.getString(it)}
            val src=if(urls.isEmpty())"" else urls[n%urls.size]
            val raw=l.optString("text")
            val parts=raw.split('|')
            var text=when(kind){
                "clock"->clock.format(Date(now))
                "timer"->{val seconds=max(0L,if(l.optLong("until")>0)(l.optLong("until")-now)/1000 else (raw.toLongOrNull()?:300L)-a.seconds.toLong())
                    "%02d:%02d".format(seconds/60,seconds%60)}
                "price"->if(product==null||product.isNull("price"))return else raw+"  "+String.format(Locale.KOREA,"%,d원",product.getLong("price"))
                "product"->product?.optString("name")?:return
                "list"->sales?.getJSONArray("items")?.objects()?.take(5)?.joinToString("\n"){it.getString("name")}?.ifEmpty{null}?:return
                "shape","image"->""
                else->parts[n%parts.size]
            }
            if(kind=="effect"&&src.isEmpty()){
                paint(l.color("color"));c.clipRect(0f,0f,w,h)
                for(i in 0 until min(l.optInt("count"),if(slow)15 else 70)){
                    p.textSize=l.num("size")*(.6f+i%4*.15f)
                    c.drawText(text,w*((i*37+13)%98)/100+sin(i+time)*distance*.16f,(h+p.textSize)*((time/(5+i%4)+i*.171f)%1),p)
                };return
            }
            val style=l.optInt("style")
            val radius=when(style){1,4,6->0f;3->h/2;else->l.num("radius")}
            val shape=Path().apply{
                when(style){
                    4->{moveTo(0f,0f);lineTo(w,0f);lineTo(.94f*w,h/2);lineTo(w,h);lineTo(0f,h);lineTo(.06f*w,h/2);close()}
                    5->{moveTo(0f,0f);lineTo(w,0f);lineTo(w,.85f*h);lineTo(w*.32f,.85f*h);lineTo(.24f*w,h);lineTo(.24f*w,.85f*h);lineTo(0f,.85f*h);close()}
                    else->addRoundRect(0f,0f,w,h,radius,radius,Path.Direction.CW)
                }
            }
            c.clipPath(shape)
            if(style in 1..11){
                paint(l.color("bg"));p.alpha=if(style==7)100 else (l.num("alpha")*2.55f).toInt()
                if(style==11)p.shader=LinearGradient(0f,0f,w,h,l.color("bg"),l.color("bg2"),Shader.TileMode.CLAMP)
                c.drawRect(0f,0f,w,h,p)
                if(style in 8..10){
                    p.color=l.color("bg2");p.strokeWidth=5f;p.alpha=133
                    if(style==8)for(i in -h.toInt()..w.toInt() step 18)c.drawLine(i.toFloat(),0f,i+h,h,p)
                    else for(i in 0..w.toInt() step 24)for(j in 0..h.toInt() step 24){
                        val x=i.toFloat();val y=j.toFloat()
                        if(style==10)c.drawCircle(x,y,3f,p)
                        else {c.drawRect(x,y,x+12,y+12,p);c.drawRect(x+12,y+12,x+24,y+24,p)}
                    }
                }
            }
            if(src.isNotEmpty())images[src]?.let{b->
                val height=if(kind=="effect").76f*h else h
                val factor=(if(kind=="effect")min(w/b.width,height/b.height) else max(w/b.width,height/b.height))*l.num("crop")
                val bw=factor*b.width/2;val bh=factor*b.height/2
                c.save();c.translate(w/2,height/2)
                if(l.optBoolean("flip"))c.scale(-1f,1f)
                paint()
                val k=l.num("contrast")/100
                val d=128*(1-k)+(l.num("brightness")-100)*2.55f
                if(k!=1f||d!=0f||l.optInt("saturation")!=100){
                    p.colorFilter=ColorMatrixColorFilter(ColorMatrix().apply{
                        setSaturation(l.num("saturation")/100)
                        postConcat(ColorMatrix(floatArrayOf(k,0f,0f,0f,d,0f,k,0f,0f,d,0f,0f,k,0f,d,0f,0f,0f,1f,0f)))
                    })
                }
                c.drawBitmap(b,null,RectF(-bw,-bh,bw,bh),p);c.restore()
            }
            if(l.num("border")>0){
                paint(l.color("line"));p.style=Paint.Style.STROKE;p.strokeWidth=l.num("border")*2;c.drawPath(shape,p)
            }
            if(text.isEmpty())return
            if(l.optBoolean("vertical"))text=text.codePoints().toArray().joinToString("\n"){String(Character.toChars(it))}
            if(motion==10||motion==11)text=text.substring(0,text.offsetByCodePoints(0,(text.codePointCount(0,text.length)*min(1f,v*1.6f)).toInt()))
            lettering(l,text,w,h,v,kind=="banner",kind=="effect")
        }finally{c.restoreToCount(layer)}
    }
    private fun lettering(l:JSONObject,text:String,w:Float,h:Float,v:Float,banner:Boolean,effect:Boolean){
        paint(l.color("color"))
        p.typeface=Typeface.create(fontNames[l.optInt("font")],(if(l.optBoolean("bold"))1 else 0)+(if(l.optBoolean("italic"))2 else 0))
        p.isUnderlineText=l.optBoolean("underline");p.isStrikeThruText=l.optBoolean("strike")
        p.textSize=l.num("size");p.letterSpacing=l.num("spacing")/p.textSize
        val label=if(banner)l.optString("label") else ""
        val pad=min(l.num("pad"),min(w,h)/4)
        val labelW=if(label.isEmpty())0f else min(w*.5f,p.measureText(label)+32f)
        val width=max(1f,w-pad*2-labelW)
        val motion=l.optInt("motion")
        val flow=motion==1||motion==2
        val lines=text.lines()
        val area=if(effect)h*.24f else h
        p.textSize*=min(1f,min((area-pad*2).coerceAtLeast(1f)/(p.textSize*lines.size*l.num("leading")),if(flow)1f else width/max(1f,lines.maxOf{p.measureText(it)})))
        val lineH=p.textSize*l.num("leading")
        val top=if(effect)h-area else when(l.optString("valign")){"top"->pad;"bottom"->h-pad-lineH*lines.size;else->(h-lineH*lines.size)/2}
        val accent=l.color("color2")
        c.save();c.clipRect(labelW,0f,w,h)
        for((i,line) in lines.withIndex()){
            val len=p.measureText(line)
            val dir=if(motion==1)v else 1f-v
            val x=labelW+pad+if(flow)width-(width+len)*dir else when(l.optString("align")){"left"->0f;"right"->width-len;else->(width-len)/2}
            val y=top+lineH*(i+.5f)-(p.ascent()+p.descent())/2
            val color=if(motion==19)Color.HSVToColor(floatArrayOf(v*360,.56f,1f)) else l.color("color")
            p.shader=null
            if(l.num("shadow")>0||l.optBoolean("shine"))p.setShadowLayer(max(l.num("shadow"),2f),l.num("dx"),l.num("dy"),if(l.optBoolean("shine"))accent else l.color("line"))
            p.style=Paint.Style.STROKE;p.strokeJoin=Paint.Join.ROUND
            fun outline(n:Float,col:Int){p.strokeWidth=n*2;p.color=col;c.drawText(line,x,y,p)}
            if(l.num("outline2")>0)outline(l.num("outline")+l.num("outline2"),accent)
            if(l.num("outline")>0)outline(l.num("outline"),l.color("line"))
            p.style=Paint.Style.FILL;p.color=color
            if(l.optBoolean("gradient")||motion==17){
                val start=if(motion==17)w*(v*2-1) else 0f
                p.shader=LinearGradient(start,0f,start+w,0f,color,accent,Shader.TileMode.MIRROR)
            }
            c.drawText(line,x,y,p)
            val word=l.optString("highlight")
            if(word.isNotBlank()){
                p.shader=null;p.color=accent
                var idx=line.indexOf(word)
                while(idx>=0){c.drawText(word,x+p.measureText(line,0,idx),y,p);idx=line.indexOf(word,idx+word.length)}
            }
        }
        c.restore()
        if(labelW>0){
            val size=p.textSize;paint(l.color("bg2"));c.drawRect(0f,0f,labelW,h,p)
            p.textSize=size;p.color=Color.WHITE;p.textAlign=Paint.Align.CENTER
            p.textSize*=min(1f,(labelW*.88f)/max(1f,p.measureText(label)))
            c.drawText(label,labelW/2,h/2-(p.ascent()+p.descent())/2,p)
        }
    }
    override fun close(){tone?.release();bitmap.recycle()}
}
