package com.klivebox.klive

import android.app.*
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build

class StudioService:Service(){
    override fun onBind(intent:Intent?)=null
    override fun onStartCommand(intent: Intent?, flags:Int, startId:Int):Int{
        if(intent?.action=="stop"){
            StudioController.current?.stop(end=true)
            stopSelf()
            return START_NOT_STICKY
        }
        val nm=getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel("live","방송 상태",NotificationManager.IMPORTANCE_LOW))
        val open=PendingIntent.getActivity(this,0,Intent(this,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE)
        val stop=PendingIntent.getService(this,1,Intent(this,StudioService::class.java).setAction("stop"),PendingIntent.FLAG_IMMUTABLE)
        val notif=Notification.Builder(this,"live").setSmallIcon(R.drawable.mark)
            .setContentTitle("K-LIVE 방송 연결 중").setContentText("카메라와 마이크를 사용 중입니다.")
            .setOngoing(true).setContentIntent(open).addAction(android.R.drawable.ic_media_pause,"방송 종료",stop).build()
        if(Build.VERSION.SDK_INT>=30) startForeground(371,notif,ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
        else startForeground(371,notif)
        return START_NOT_STICKY
    }
    // 앱을 밀어서 닫아도 방송은 유지한다. 다시 열어 [송출 연결]로 이어 간다.
    override fun onTaskRemoved(rootIntent:Intent?){ StudioController.current?.stop();stopSelf() }
}
