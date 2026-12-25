package com.klivebox.klive

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.*

fun JSONArray.objects()=(0 until length()).map{getJSONObject(it)}
fun JSONObject.num(key:String,default:Double=0.0)=optDouble(key,default).toFloat()
fun JSONObject.copyJson()=JSONObject(toString())
data class Phase(val seconds:Float,val cycle:Float,val alpha:Float,val scale:Float,val offset:Float)
fun phase(layer:JSONObject,ms:Long):Phase?{
    val t=ms/1000f-layer.num("delay")
    val duration=layer.num("duration")
    if(t<0||duration>0&&t>=duration||layer.optBoolean("hidden"))return null
    val motion=layer.optInt("motion")
    val period=(if(layer.optString("kind")=="banner")9f else 3f)/layer.num("speed",1.0)
    val loop=period+layer.num("gap")
    val repeat=layer.optInt("repeat").let{if(it==0&&motion in 12..15)1 else it}
    val cycle=if(repeat>0&&t>=repeat*loop)1f else min(1f,(t%loop)/period)
    val intro=min(1f,t*2)
    val end=if(duration>0)min(1f,(duration-t)*2) else 1f
    val enter=layer.optString("enter")
    val exit=layer.optString("exit")
    val alpha=(if(enter=="페이드")intro else 1f)*(if(exit=="페이드")end else 1f)
    val scale=(if(enter=="확대")intro else 1f)*(if(exit=="축소")end else 1f)
    val offset=(if(enter=="왼쪽")intro-1 else 0f)+(if(exit=="오른쪽")1-end else 0f)
    return Phase(t,cycle,alpha,scale,offset)
}
data class Alert(val message:String,val image:String="",val purchase:Boolean=false)
class Triggers{
    private var prior:JSONObject?=null
    private val seen=linkedSetOf<String>()
    private val fired=mutableSetOf<Long>()
    private var lastPaidAt=0L
    fun update(scene:JSONObject,sale:JSONObject,now:Long):List<Alert>{
        val old=prior
        prior=sale
        val result=mutableListOf<Alert>()
        val orders=sale.getJSONArray("items").objects().sortedBy{it.optLong("at")}.filter{seen.add(it.getString("id"))}
        while(seen.size>500)seen.remove(seen.first())
        if(old==null)return result
        if(scene.optString("purchase")=="app"){
            val art=sale.optString("sticker")
            if(orders.size>4)result.add(Alert("새 주문 ${orders.size}건 · 감사합니다!",art,true))
            else orders.forEach{result.add(Alert(it.getString("name")+"님, 주문 감사합니다!",art,true))}
        }
        val product=sale.optJSONObject("product")
        val previous=old.optJSONObject("product")
        val changed=product!=null&&product.optString("id")!=previous?.optString("id")
        val count=sale.optInt("count")
        val paid=count>old.optInt("count")
        val stock=product?.optInt("stock",-1)?:-1
        val before=previous?.optInt("stock",-1)?:-1
        fun crosses(k:String,n:Double)=n>0&&old.optDouble(k)<n&&sale.optDouble(k)>=n
        fun scheduled(key:String,lead:Long):Boolean{
            val target=scene.optLong(key)-lead
            return target>0&&now-target in 0..30000&&target !in fired
        }
        scene.getJSONArray("rules").objects().forEach{rule->
            val value=rule.optDouble("value")
            val matched=when(rule.optString("trigger")){
                "첫 결제"->paid&&old.optInt("count")==0
                "구매 감사"->paid
                "연속 주문"->paid&&(count-old.optInt("count")>1||now-lastPaidAt<60000&&lastPaidAt>0)
                "주문 목표"->crosses("count",value)
                "매출 목표"->crosses("amount",value)
                "재고 임박"->stock>0&&stock<=value&&(changed||before>value)
                "품절"->stock==0&&(changed||before>0)
                "쿠폰 발급"->sale.optInt("coupons")>old.optInt("coupons")
                "타임세일"->scheduled("saleAt",0)
                "마감 임박"->scheduled("endAt",60000)
                "소개 상품 변경"->changed
                else->false
            }
            if(matched)result.add(Alert(rule.getString("text"),alertImage(rule.optString("art"))))
        }
        if(scheduled("saleAt",0))fired.add(scene.optLong("saleAt"))
        if(scheduled("endAt",60000))fired.add(scene.optLong("endAt")-60000)
        if(paid)lastPaidAt=now
        return result
    }
}
