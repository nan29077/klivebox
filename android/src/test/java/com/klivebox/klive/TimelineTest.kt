package com.klivebox.klive

import org.json.JSONObject
import org.json.JSONArray
import org.junit.Assert.*
import org.junit.Test
import java.io.File

class TimelineTest{
    private val catalog=JSONObject(File("build/catalog/studio.json").readText())
    private val scene=catalog.getJSONObject("blank").put("purchase","app")
    private fun order(count:Int,stock:Int=25)=JSONObject().apply{
        put("count",count);put("amount",count*1200);put("coupons",0)
        put("product",JSONObject().put("id","a").put("stock",stock))
        put("items",JSONArray().apply{
            for(i in 1..count)put(JSONObject().put("id","order$i").put("name","김*").put("at",10000L+i))
        })
    }
    @Test fun catalogAndTiming(){
        assertEquals(242,catalog.getJSONArray("templates").length())
        assertEquals(50,catalog.getJSONArray("faceArt").length())
        for(design in catalog.getJSONArray("templates").objects()){
            for(layer in design.getJSONArray("layers").objects()){
                for(t in listOf(0L,1020L,7000L,3600000L)){
                    phase(layer,t)?.let{assertTrue(it.alpha in 0f..1f&&it.cycle in 0f..1f&&it.scale.isFinite())}
                }
            }
        }
    }
    @Test fun repeatAndDeadline(){
        val l=JSONObject().put("delay",3).put("duration",9).put("enter","페이드").put("exit","축소").put("repeat",1)
        assertNull(phase(l,2999))
        assertEquals(.5f,phase(l,3250)!!.alpha)
        assertEquals(1f,phase(l,7100)!!.cycle)
        assertEquals(.5f,phase(l,11750)!!.scale)
        assertNull(phase(l,12000))
        assertNull(phase(l.put("hidden",true),8000))
    }
    @Test fun dedupAndBurst(){
        val t=Triggers()
        assertTrue(t.update(scene,order(4),0).isEmpty())
        assertEquals(1,t.update(scene,order(5),1).size)
        assertTrue(t.update(scene,order(5),2).isEmpty())
        assertTrue(t.update(scene,order(12),3).single().message.contains("7건"))
        assertTrue(t.update(scene.put("purchase","web"),order(13),4).isEmpty())
    }
    @Test fun goalsAndSoldOut(){
        val t=Triggers()
        scene.put("purchase","external")
        listOf("첫 결제","주문 목표","매출 목표","품절","재고 임박","타임세일").forEach{
            scene.getJSONArray("rules").put(JSONObject().put("trigger",it).put("text",it).put("value",if(it=="매출 목표")2400 else 2))
        }
        scene.put("saleAt",110000)
        assertTrue(t.update(scene,order(0),100000).isEmpty())
        assertEquals(3,t.update(scene,order(1,2),110000).size)
        assertEquals(3,t.update(scene,order(2,0),120000).size)
        assertTrue(t.update(scene,order(2,0),130000).isEmpty())
    }
}
