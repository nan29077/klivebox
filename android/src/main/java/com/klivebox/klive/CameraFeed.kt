package com.klivebox.klive

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Rect
import android.graphics.SurfaceTexture
import android.hardware.camera2.*
import android.os.Handler
import android.view.Surface
import kotlin.math.abs
import kotlin.math.roundToInt

class CameraFeed(context:Context,private val handler:Handler,private val input:SurfaceTexture,private val error:()->Unit){
    private val manager=context.getSystemService(CameraManager::class.java)
    private var camera:CameraDevice?=null
    private var capture:CameraCaptureSession?=null
    private var output:Surface?=null
    private var info:CameraCharacteristics?=null
    private var generation=0
    var rotation=90
    var aspect=9f/16f
    var zoom=1f
    var ev=0f
    @SuppressLint("MissingPermission")
    fun open(front:Boolean){
        close()
        val now=generation
        val lens=if(front)CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
        val id=manager.cameraIdList.firstOrNull{manager.getCameraCharacteristics(it)[CameraCharacteristics.LENS_FACING]==lens}
            ?:return error()
        val data=manager.getCameraCharacteristics(id)
        info=data
        rotation=data[CameraCharacteristics.SENSOR_ORIENTATION]?:90
        val size=data[CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP]!!.getOutputSizes(SurfaceTexture::class.java)
            .minBy{abs(it.width-1280)+abs(it.height-720)}
        aspect=if(rotation%180==0)size.width.toFloat()/size.height else size.height.toFloat()/size.width
        input.setDefaultBufferSize(size.width,size.height)
        val surface=Surface(input)
        output=surface
        manager.openCamera(id,object:CameraDevice.StateCallback(){
            override fun onOpened(d:CameraDevice){
                if(now!=generation){d.close();return}
                camera=d
                try{
                    d.createCaptureSession(listOf(surface),object:CameraCaptureSession.StateCallback(){
                        override fun onConfigured(s:CameraCaptureSession){
                            if(now!=generation){s.close();return}
                            capture=s
                            update()
                        }
                        override fun onConfigureFailed(s:CameraCaptureSession){if(now==generation)error()}
                    },handler)
                }catch(_:Exception){if(now==generation)error()}
            }
            override fun onDisconnected(d:CameraDevice){d.close();if(now==generation)error()}
            override fun onError(d:CameraDevice,code:Int){onDisconnected(d)}
        },handler)
    }
    fun update(){
        val d=camera?:return
        val data=info?:return
        val stream=capture?:return
        try{
            val req=d.createCaptureRequest(CameraDevice.TEMPLATE_RECORD)
            req.addTarget(output!!)
            data[CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE]?.let{
                val scale=zoom.coerceIn(1f,data[CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM]?:1f)
                val w=(it.width()/scale/2).toInt()
                val h=(it.height()/scale/2).toInt()
                req.set(CaptureRequest.SCALER_CROP_REGION,Rect(it.centerX()-w,it.centerY()-h,it.centerX()+w,it.centerY()+h))
            }
            data[CameraCharacteristics.CONTROL_AE_COMPENSATION_RANGE]?.let{
                req.set(CaptureRequest.CONTROL_AE_EXPOSURE_COMPENSATION,(ev*(if(ev<0)-it.lower else it.upper)).roundToInt())
            }
            if(data[CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES]?.contains(CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO)==true)
                req.set(CaptureRequest.CONTROL_AF_MODE,CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO)
            stream.setRepeatingRequest(req.build(),null,handler)
        }catch(_:Exception){error()}
    }
    fun close(){
        generation++
        capture?.close();capture=null
        camera?.close();camera=null
        output?.release();output=null
    }
}
