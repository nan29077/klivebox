package com.klivebox.klive

import android.content.Context
import androidx.core.graphics.createBitmap
import android.graphics.Bitmap
import android.os.SystemClock
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarker
import java.nio.ByteBuffer
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.*

data class Face(val x:Float,val y:Float,val w:Float,val h:Float,val angle:Float,
    val left:Float,val right:Float,val eyes:Float,val lips:Float,val smile:Boolean,val blink:Boolean,val time:Long,
    val mouthX:Float,val mouthW:Float,val mouthH:Float,val gap:Float,val noseX:Float,val noseY:Float,
    val leftOpen:Float,val rightOpen:Float, val foreheadX:Float,val foreheadY:Float,
    val cheekLX:Float,val cheekLY:Float,val cheekRX:Float,val cheekRY:Float)

// 외부 추적기를 연결할 때도 얼굴 좌표는 세로 출력 기준으로 정규화한다.
interface FaceTracker:AutoCloseable{
    fun analyze(rgba:ByteBuffer,now:Long):Face?
}
class LocalTracker(context:Context):FaceTracker{
    private val bitmap=createBitmap(180,320,Bitmap.Config.ARGB_8888)
    private val landmarker=FaceLandmarker.createFromOptions(context,FaceLandmarker.FaceLandmarkerOptions.builder()
        .setBaseOptions(BaseOptions.builder().setModelAssetPath("face_landmarker.task").build())
        .setNumFaces(1).setRunningMode(RunningMode.VIDEO).setOutputFaceBlendshapes(true).build())
    override fun analyze(rgba:ByteBuffer,now:Long):Face?{
        rgba.rewind();bitmap.copyPixelsFromBuffer(rgba)
        val image=BitmapImageBuilder(bitmap).build()
        val result=try{landmarker.detectForVideo(image,now)}finally{image.close()}
        val points=result.faceLandmarks().firstOrNull()?:return null
        val scores=result.faceBlendshapes().orElse(emptyList()).firstOrNull()?.associate{it.categoryName() to it.score()}.orEmpty()
        fun x(i:Int)=points[i].x()
        fun y(i:Int)=points[i].y()
        // 세로 화면 비율을 적용한 다음에 회전해야 기울어진 얼굴의 실제 폭이 유지된다.
        val angle=atan2((y(263)-y(33))*1280,(x(263)-x(33))*720)
        val cs=cos(angle);val sn=sin(angle)
        val cx=(x(10)+x(152)+x(234)+x(454))*.25f
        val cy=(y(10)+y(152)+y(234)+y(454))*.25f
        fun u(i:Int)=(x(i)-cx)*720*cs+(y(i)-cy)*1280*sn
        fun v(i:Int)=(y(i)-cy)*1280*cs-(x(i)-cx)*720*sn
        val w=u(454)-u(234);val h=v(152)-v(10)
        if(w<24||h<30||!w.isFinite()||!h.isFinite())return null
        val eyeY=(v(145)+v(159)+v(374)+v(386))*.25f/h
        val mouthH=max(.018f,(v(17)-v(0))*.5f/h)
        return Face(cx,cy,w/720,h/1280,angle,
            (u(33)+u(133))*.5f/w,(u(362)+u(263))*.5f/w,eyeY,(v(0)+v(17))*.5f/h,
            max(scores["mouthSmileLeft"]?:0f,scores["mouthSmileRight"]?:0f)>.43f,
            max(scores["eyeBlinkLeft"]?:0f,scores["eyeBlinkRight"]?:0f)>.48f,now,
            (u(61)+u(291))*.5f/w,((u(291)-u(61))*.5f/w).coerceIn(.06f,.32f),
            mouthH,((v(14)-v(13))*.5f/h).coerceIn(0f,mouthH),u(1)/w,v(1)/h,
            ((v(145)-v(159))/h*20).coerceIn(0f,1f),((v(374)-v(386))/h*20).coerceIn(0f,1f),
            u(10)/w,v(10)/h,u(50)/w,v(50)/h,u(280)/w,v(280)/h)
    }
    override fun close(){landmarker.close();bitmap.recycle()}
}
class FaceWorker(private val context:Context,private val failed:()->Unit):AutoCloseable{
    private val worker=Executors.newSingleThreadExecutor()
    private val busy=AtomicBoolean()
    private var tracker:FaceTracker?=null
    private var last=0L
    private val bytes=ByteBuffer.allocateDirect(180*320*4)
    @Volatile private var face:Face?=null
    @Volatile private var disabled=false
    fun latest()=face?.takeIf{SystemClock.uptimeMillis()-it.time<450}
    fun capture(slow:Boolean,read:(ByteBuffer)->Unit){
        val now=SystemClock.uptimeMillis()
        if(disabled||now-last<(if(slow)190 else 90)||!busy.compareAndSet(false,true))return
        last=now;bytes.clear();read(bytes)
        worker.execute{
            try{
                val engine=tracker?:LocalTracker(context).also{tracker=it}
                val found=engine.analyze(bytes,now)
                val old=latest()
                face=if(found==null||old==null)found else found.copy(x=found.x*.72f+old.x*.28f,y=found.y*.72f+old.y*.28f,angle=found.angle*.65f+old.angle*.35f)
            }catch(_:Exception){disabled=true;failed()}finally{busy.set(false)}
        }
    }
    override fun close(){worker.execute{tracker?.close()};worker.shutdown()}
}
