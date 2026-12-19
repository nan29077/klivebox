package com.klivebox.klive

import android.content.Context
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
    val left:Float,val right:Float,val eyes:Float,val lips:Float,val smile:Boolean,val blink:Boolean,val time:Long)

// 외부 추적기를 연결할 때도 얼굴 좌표는 세로 출력 기준으로 정규화한다.
interface FaceTracker:AutoCloseable{
    fun analyze(rgba:ByteBuffer,now:Long):Face?
}
class LocalTracker(context:Context):FaceTracker{
    private val bitmap=Bitmap.createBitmap(180,320,Bitmap.Config.ARGB_8888)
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
        return Face((x(234)+x(454))/2,(y(10)+y(152))/2,abs(x(454)-x(234)),abs(y(152)-y(10)),
            atan2((y(263)-y(33))*1280,(x(263)-x(33))*720),
            (x(33)+x(133))/2,(x(362)+x(263))/2,(y(33)+y(263))/2,y(13),
            (scores["mouthSmileLeft"]?:0f)>.43f,(scores["eyeBlinkLeft"]?:0f)>.48f,now)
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
