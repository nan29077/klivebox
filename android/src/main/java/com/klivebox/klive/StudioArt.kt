package com.klivebox.klive

import org.json.JSONObject

private val packaged = Regex("/hq/(chat-effects|purchase-overlay|studio)/[a-zA-Z0-9_-]+[.]webp")
fun packagedArt(src:String) = packaged.matches(src)

fun JSONObject.faceParts(index:Int) =
    getJSONArray("faceArt").optJSONArray(index-1)?.objects().orEmpty()

fun JSONObject.particle(layer:JSONObject):String {
    if(layer.optString("kind")!="effect" || layer.optString("src").isNotEmpty())return ""
    val item=getJSONObject("particleArt").optJSONObject(layer.optString("art"))?:return ""
    return if(layer.optString("text").let{it.isEmpty() || it==item.getString("legacy")})item.getString("src") else ""
}

fun JSONObject.thumbnail(scene:JSONObject):String {
    val layers=scene.getJSONArray("layers").objects().filterNot{it.optBoolean("hidden")}
    return layers.map{it.optString("src")}.firstOrNull{it.isNotEmpty()}
        ?:faceParts(scene.optInt("face")).firstOrNull()?.getString("src")
        ?:layers.map{particle(it)}.firstOrNull{it.isNotEmpty()}.orEmpty()
}

fun alertImage(id:String)=if(id.matches(Regex("[a-zA-Z0-9_-]+")))"/hq/chat-effects/$id.webp" else ""
