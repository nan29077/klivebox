package com.klivebox.klive

import org.json.JSONObject
import kotlin.math.floor

// app/src/lib/klive/playback.ts와 같은 밀리초 기준으로 재생한다.
data class Picture(val poster:String,val sheet:String=poster,val cols:Int=1,val rows:Int=1,val frame:Int=0)
fun pictureAt(layer:JSONObject,seconds:Float):Picture {
    val slides=layer.getJSONArray("slides")
    val list=(listOf(layer.optString("src"))+(0 until slides.length()).map{slides.getString(it)})
        .filter{it.isNotEmpty()}.distinct()
    if(list.isEmpty())return Picture("")
    val period=layer.num("slideTime",3.0)/layer.num("speed",1.0)
    val index=if(list.size==1)0 else (seconds/period).toInt()
    val src=list[index%list.size]
    val clip=layer.optJSONArray("clips")?.objects()?.find{it.optString("src")==src}?:return Picture(src)
    val delays=clip.getJSONArray("delays")
    val n=delays.length()
    val cols=clip.getInt("cols")
    val direction=layer.optString("playback")
    val order=when(direction){
        "역방향"->(n-1 downTo 0).toList()
        "왕복"->(0 until n).toList()+(n-2 downTo 1)
        else->(0 until n).toList()
    }
    val total=order.sumOf{delays.getInt(it)}
    val ms=floor((seconds-period*index)*1000*layer.num("playRate",1.0)).toLong().coerceAtLeast(0)
    val loops=layer.optInt("loops")
    var t=ms%total
    val frame=when{
        direction=="정지"->layer.optInt("still",1).coerceIn(1,n)-1
        loops>0&&ms>=loops.toLong()*total->if(direction=="왕복")0 else order.last()
        else->order.first{t-=delays.getInt(it);t<0}
    }
    return Picture(src,clip.getString("sheet"),cols,(n+cols-1)/cols,frame)
}
