package com.klivebox.klive

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import kotlin.math.max

class Images(private val context:Context){
    private val client=OkHttpClient.Builder().followRedirects(false).callTimeout(7,TimeUnit.SECONDS).build()
    @Volatile private var active:Map<String,Bitmap> = emptyMap()
    @Volatile private var sticker:Pair<String,Bitmap>?=null
    operator fun get(url:String)=active[url]?:sticker?.takeIf{it.first==url}?.second

    // 다음 디자인이 모두 준비되기 전에는 현재 방송의 이미지를 퇴출하지 않는다.
    fun activate(next:Map<String,Bitmap>){active=next}
    fun prepareSticker(url:String){
        val bitmap=load(url)?:return
        sticker=url to bitmap
    }
    @Synchronized fun prepare(scene:JSONObject,catalog:JSONObject):Map<String,Bitmap>?{
        val urls=linkedSetOf<String>()
        catalog.faceParts(scene.optInt("face")).forEach{urls.add(it.getString("src"))}
        val alerts=scene.getJSONArray("rules").objects().map{alertImage(it.optString("art"))}.toSet()
        for(item in scene.getJSONArray("layers").objects()){
            val slides=item.getJSONArray("slides")
            if(item.optBoolean("hidden"))continue
            val clips=item.optJSONArray("clips")?.objects().orEmpty().associate{it.getString("src") to it.getString("sheet")}
            fun add(src:String){urls.add(clips[src]?:src)}
            urls.add(catalog.particle(item))
            add(item.optString("src"))
            for(i in 0 until slides.length())add(slides.getString(i))
        }
        val ready=mutableMapOf<String,Bitmap>()
        var memory=0
        for(src in urls.filter{it.isNotBlank()}){
            val bitmap=get(src)?:load(src)?:return null
            memory+=bitmap.allocationByteCount
            if(memory>24*1024*1024)return null
            ready[src]=bitmap
        }
        // 구버전의 알 수 없는 규칙은 문구만 표시한다.
        for(src in alerts.filter{it.isNotEmpty()}){
            if(src in ready)continue
            val bitmap=get(src)?:runCatching{load(src)}.getOrNull()?:continue
            memory+=bitmap.allocationByteCount
            if(memory>24*1024*1024)return null
            ready[src]=bitmap
        }
        return ready
    }
    fun thumbnail(src:String)=runCatching{load(src,144)}.getOrNull()
    private fun load(src:String,limit:Int=1200):Bitmap?{
        val bytes=if(packagedArt(src)){
            context.assets.open(src.removePrefix("/hq/")).use{it.readBytes()}
        }else{
            val path=when{
                src.startsWith("/uploads/")->BuildConfig.ORIGIN+src
                src.startsWith("https://")->src
                else->return null
            }
            client.newCall(Request.Builder().url(path).build()).execute().use{response->
                val body=response.body?:return null
                if(!response.isSuccessful||body.contentLength() !in 1..6291456L)return null
                body.bytes()
            }
        }
        val settings=BitmapFactory.Options().apply{inJustDecodeBounds=true}
        BitmapFactory.decodeByteArray(bytes,0,bytes.size,settings)
        if(settings.outWidth.toLong()*settings.outHeight !in 1..12000000L)return null
        settings.inJustDecodeBounds=false
        while(max(settings.outWidth,settings.outHeight)/settings.inSampleSize.coerceAtLeast(1)>limit)
            settings.inSampleSize=settings.inSampleSize.coerceAtLeast(1)*2
        return BitmapFactory.decodeByteArray(bytes,0,bytes.size,settings)
    }
}
