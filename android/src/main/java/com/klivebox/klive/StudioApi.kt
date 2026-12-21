package com.klivebox.klive

import android.content.Context
import androidx.core.content.edit
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.security.KeyStore
import java.util.concurrent.TimeUnit
import javax.crypto.*
import javax.crypto.spec.GCMParameterSpec

fun payload(vararg entries: Pair<String,Any?>) = JSONObject().apply { entries.forEach { put(it.first,it.second) } }
class ApiFailure(val status:Int, message:String):Exception(message)
class StudioApi(context:Context) {
    private val prefs=context.getSharedPreferences(if(BuildConfig.DEBUG)"device-"+BuildConfig.ORIGIN.substringAfter("://").substringBefore(":") else "device",Context.MODE_PRIVATE)
    private val client=OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
        .readTimeout(18,TimeUnit.SECONDS).connectTimeout(8,TimeUnit.SECONDS).retryOnConnectionFailure(false).build()
    private val stream=client.newBuilder().readTimeout(45,TimeUnit.SECONDS).build()
    private val mutex=Mutex()
    private var access=""
    private var until=0L
    private val api=BuildConfig.ORIGIN+"/api/klive"
    private val key:SecretKey by lazy {
        val store=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
        (store.getKey("klive",null) as? SecretKey)?:KeyGenerator.getInstance("AES","AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder("klive",KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build())
        }.generateKey()
    }
    private fun save(data:JSONObject) {
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE,key)
        val secret=cipher.iv+cipher.doFinal(data.getString("refresh").toByteArray())
        prefs.edit { putString("auth",Base64.encodeToString(secret,Base64.NO_WRAP)) }
        access=data.getString("access")
        until=System.currentTimeMillis()+13*60_000
    }
    private fun token():String{
        val bytes=Base64.decode(prefs.getString("auth",null)?:throw ApiFailure(401,"다시 로그인해 주세요."),Base64.NO_WRAP)
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE,key,GCMParameterSpec(128,bytes,0,12))
        return String(cipher.doFinal(bytes,12,bytes.size-12))
    }
    fun remembered()=prefs.contains("auth")
    fun clear(){prefs.edit { remove("auth") };access="";until=0}
    suspend fun auth(action:String,vararg entries:Pair<String,Any?>):JSONObject=withContext(Dispatchers.IO){
        val result=fetch("",payload("action" to action,"name" to Build.MODEL.take(64),*entries),"")
        if(result.has("refresh"))save(result)
        result
    }
    private fun fetch(path:String,body:JSONObject?,bearer:String):JSONObject{
        val req=Request.Builder().url(api+path)
        if(bearer.isNotEmpty())req.header("Authorization","Bearer "+bearer)
        if(body!=null)req.post(body.toString().toRequestBody("application/json".toMediaType()))
        return client.newCall(req.build()).execute().use {
            val data=runCatching{JSONObject(it.body?.string()?:"{}")}.getOrNull()
            if(!it.isSuccessful||data==null)throw ApiFailure(it.code,data?.optString("error")?.takeIf(String::isNotBlank)
                ?: "서버에 연결하지 못했어요. 네트워크와 접속 주소를 확인하세요. (HTTP ${it.code})")
            data
        }
    }
    private suspend fun bearer()=mutex.withLock{
        if(access.isEmpty()||until<=System.currentTimeMillis())auth("refresh","refresh" to token())
        access
    }
    suspend fun get(id:String="",sales:Boolean=false)=withContext(Dispatchers.IO){
        fetch(if(id.isBlank())"?mobile=1" else "?mobile=1&liveId="+id+if(sales)"&sales" else "",null,bearer())
    }
    suspend fun setup(liveId:String)=withContext(Dispatchers.IO){
        fetch("?setup"+if(liveId.isEmpty()) "" else "&liveId="+liveId,null,bearer())
    }
    suspend fun switchRoom(roomId:String)=withContext(Dispatchers.IO){
        val current=bearer()
        mutex.withLock {
            save(fetch("",payload("action" to "switchRoom","roomId" to roomId),current))
        }
    }
    suspend fun post(action:String,vararg values: Pair<String,Any?>)=withContext(Dispatchers.IO){
        fetch("",payload("action" to action,*values),bearer())
    }
    // 모바일 브라우저와 로그인 상태가 다르므로 눌렀을 때만 이 기기의 다운로드 링크를 발급한다.
    suspend fun updateUrl():String=withContext(Dispatchers.IO){
        val path=fetch("/apk?version",null,bearer()).optString("href")
        if(!path.startsWith("/api/klive/apk?t="))throw ApiFailure(503,"설치 파일을 준비 중입니다. 잠시 후 다시 시도해 주세요.")
        BuildConfig.ORIGIN+path
    }
    suspend fun update():Boolean=withContext(Dispatchers.IO){
        val now=System.currentTimeMillis()
        if(now-prefs.getLong("checked",0)>86400000){
            val info=fetch("/apk?version",null,"")
            prefs.edit { putLong("checked",now);putInt("code",if(info.optBoolean("ready"))info.optInt("code") else 0) }
        }
        prefs.getInt("code",0)>BuildConfig.VERSION_CODE
    }
    suspend fun events(id:String,callback:(String)->Unit)=withContext(Dispatchers.IO){
        val req=Request.Builder().url(api+"?events&liveId="+id).header("Authorization","Bearer "+bearer()).build()
        val call=stream.newCall(req)
        suspendCancellableCoroutine<Unit>{wait->
            wait.invokeOnCancellation{call.cancel()}
            call.enqueue(object:Callback{
                override fun onFailure(call:Call,e:java.io.IOException){if(wait.isActive)wait.resumeWith(Result.failure(e))}
                override fun onResponse(call:Call,response:Response){
                    val result=runCatching {
                        response.use{
                            if(!it.isSuccessful)throw ApiFailure(it.code,"연결을 확인하세요.")
                            val source=it.body!!.source()
                            while(wait.isActive){
                                val line=source.readUtf8Line()?:break
                                if(line.startsWith("data: "))callback(line.substring(6))
                            }
                        }
                    }
                    if(wait.isActive)wait.resumeWith(result)
                }
            })
        }
    }
}
