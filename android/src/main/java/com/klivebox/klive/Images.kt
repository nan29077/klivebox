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
    private val cache=object:android.util.LruCache<String,Bitmap>(24*1024*1024){
        override fun sizeOf(key:String,value:Bitmap)=value.allocationByteCount
    }
    operator fun get(url:String)=cache.get(url)
    fun prepare(scene:JSONObject,sticker:String=""):Boolean{
        val urls=linkedSetOf<String>()
        if(sticker.isNotEmpty())urls.add(sticker)
        for(item in scene.getJSONArray("layers").objects()){
            val slides=item.getJSONArray("slides")
            if(item.optBoolean("hidden"))continue
            urls.add(item.optString("src"))
            for(i in 0 until slides.length())urls.add(slides.getString(i))
        }
        var memory=0
        for(src in urls.filter{it.isNotBlank()}){
            val bitmap=cache.get(src)?:load(src)?.also{cache.put(src,it)}?:return false
            memory+=bitmap.allocationByteCount
            if(memory>cache.maxSize())return false
        }
        return true
    }
    private fun load(src:String):Bitmap?{
        val bytes=if(src.matches(Regex("/hq/(chat-effects|purchase-overlay)/[a-zA-Z0-9_-]+[.]webp"))){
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
        while(max(settings.outWidth,settings.outHeight)/settings.inSampleSize.coerceAtLeast(1)>1200)
            settings.inSampleSize=settings.inSampleSize.coerceAtLeast(1)*2
        return BitmapFactory.decodeByteArray(bytes,0,bytes.size,settings)
    }
}
