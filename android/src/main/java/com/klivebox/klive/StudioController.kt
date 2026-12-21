package com.klivebox.klive

import android.app.Application
import android.content.Intent
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import android.view.View
import androidx.compose.runtime.*
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.amazonaws.ivs.broadcast.*
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import java.util.UUID

class StudioController(private val app:Application):AndroidViewModel(app){
    companion object {var current:StudioController?=null}
    private val api=StudioApi(app)
    private val service=Intent(app,StudioService::class.java)
    private val images=Images(app)
    val catalog=JSONObject(app.assets.open("studio.json").bufferedReader().use{it.readText()})
    var account by mutableStateOf<JSONObject?>(null)
    var section by mutableIntStateOf(0)
    var offline by mutableStateOf(false)
    val onAir get() = account?.optJSONObject("live")?.optString("status") == "LIVE" && id == syncedId
    val occupied get() = account?.optJSONObject("lease") != null && !started
    var qr by mutableStateOf<JSONObject?>(null)
    var setup by mutableStateOf<JSONObject?>(null)
    var setupError by mutableStateOf("")
    var notice by mutableStateOf("")
    var update by mutableStateOf(false)
    var busy by mutableStateOf(false)
    var id by mutableStateOf("")
    var title by mutableStateOf("")
    var front by mutableStateOf(true)
    var mirror by mutableStateOf(true)
    var zoom by mutableFloatStateOf(1f)
    var ev by mutableFloatStateOf(0f)
    var muted by mutableStateOf(false)
    var original by mutableStateOf(false)
    var preview by mutableStateOf<View?>(null)
    var status by mutableStateOf("")
    var health by mutableIntStateOf(0)
    var seconds by mutableLongStateOf(0L)
    var slow by mutableStateOf(false)
    var paused by mutableStateOf(false)
    val started get()=status.isNotBlank()
    // 2026-12-19 자체 송출 포인트: 남은 방송 가능 시간·미납(서버 /api/klive 응답의 points)
    var points by mutableStateOf<JSONObject?>(null)
    private val warned=mutableSetOf<Int>()
    val pointDebt get()=points?.optInt("debt")?:0
    val minutesLeft:Int? get()=points?.let{if(it.isNull("minutesLeft"))null else it.optInt("minutesLeft")}
    val pointText:String get(){
        val debt=pointDebt
        if(debt>0)return "미납 ${"%,d".format(debt)}P"
        val left=minutesLeft?:return ""
        return "남은 방송 가능 시간 약 ${maxOf(0,left)}분"
    }
    private fun applyPoints(value:JSONObject?){
        if(value==null)return
        points=value
        if(status!="방송 중")return
        val left=minutesLeft?:return
        if(left>=30){warned.clear();return}
        val level=listOf(5,10,30).firstOrNull{left<it&&it !in warned}?:return
        listOf(30,10,5).filter{it>=level}.forEach{warned.add(it)}
        notice=if(left<=0)"포인트를 모두 사용했어요. 방송은 끊기지 않지만 사용분은 미납으로 남아요. PC에서 [바로 충전]을 눌러 주세요."
            else "남은 방송 가능 시간이 약 ${left}분이에요. 방송은 끊기지 않지만 모자라면 미납으로 남아요. PC에서 [바로 충전]을 눌러 주세요."
    }
    private var syncedId by mutableStateOf("")
    val scene get()=if(id.isNotBlank()&&id==syncedId)account?.optJSONObject("scene")?.optJSONObject("data") else null
    val library get()=account?.optJSONObject("library")?.optJSONObject("data")
    private var session:BroadcastSession?=null
    private var renderer:StudioRenderer?=null
    private var token=""
    private var events:Job?=null
    private var prepare:Job?=null
    private var connect:Job?=null
    private var maintain:Job?=null
    private var tick:Job?=null
    private var pending:CompletableDeferred<Unit>?=null
    private var startedAt=0L
    private var delta=0L
    private var loaded=-1
    private var lastAck=0L
    private var lastSale=0L
    private var revision=-1
    private val sync=Mutex()
    private var stopping=false
    private val cleanup=CoroutineScope(Dispatchers.Main+SupervisorJob())

    init{
        viewModelScope.launch{update=runCatching{api.update()}.getOrDefault(false)}
        if(api.remembered())refresh()
    }
    private fun fail(e:Throwable){
        if(e is CancellationException)return
        if(e is ApiFailure&&e.status in listOf(401,403)&&account!=null && qr==null){
            leave();api.clear();account=null;section=0
        }
        if(e is java.io.IOException || (e is ApiFailure && e.status>=500)) offline=true
        notice=(e as? ApiFailure)?.message?:"네트워크 연결을 확인하고 다시 시도해 주세요."
    }
    private fun task(block:suspend ()->Unit){
        if(busy)return
        busy=true;notice=""
        viewModelScope.launch{
            try{block()}catch(e:Exception){fail(e)}finally{busy=false}
        }
    }
    fun downloadUpdate(open:(String)->Unit)=task { open(api.updateUrl()) }
    fun claim(value:String)=task{qr=api.auth("claim","code" to value)}
    fun redeem()=task{
        val data=api.auth("redeem","claim" to qr!!.getString("claim"))
        qr=null
        account=null
        points=null
        section=0
        reload()
        if(!data.isNull("liveId")){
            val key=data.getString("liveId")
            val item=account?.optJSONArray("shows")?.objects()?.find{it.optString("id")==key}
            if(item?.optString("platform")=="IVS")select(key)
            else if(item!=null) openForm(key)
            else notice="이미 종료된 방송이에요. 방송 목록을 확인해 주세요."
        }
    }
    fun login(email:String,password:String)=task{
        api.auth("login","email" to email.trim(),"password" to password)
        section=0
        reload()
    }
    fun switchRoom(roomId:String)=task{
        if(started || id.isNotEmpty() || roomId==account?.optString("roomId"))return@task
        sync.withLock { api.switchRoom(roomId) }
        account=null
        setup=null
        points=null
        section=0
        reload()
    }
    fun connectDirect(liveId:String)=task{
        val room=account?.getString("roomId")?:return@task
        api.post("connectDirect","roomId" to room,"liveId" to liveId)
        reload()
        select(liveId)
    }
    // 앱 복귀 시 웹에서 시작한 방송을 즉시 반영하고 편집 중인 화면은 덮어쓰지 않는다.
    fun syncHome(){
        if(busy||started||id.isNotEmpty()||account==null||setup!=null||qr!=null||sync.isLocked)return
        viewModelScope.launch{
            try{reload()}catch(e:Exception){
                if(e is ApiFailure && e.status in listOf(401,403))fail(e)
                else if(e !is CancellationException)offline=true
            }
        }
    }
    fun editShow(liveId:String="")=task{openForm(liveId)}
    private suspend fun openForm(liveId:String){
        val data=api.setup(liveId)
        if(data.getString("roomId")!=account?.optString("roomId"))throw ApiFailure(409,"방송실을 새로고침해 주세요.")
        setupError=""
        setup=data.put("liveId",liveId)
    }
    fun saveShow(title:String,presenter:String,products:List<String>)=task{
        val data=setup?:return@task
        val liveId=data.getString("liveId")
        val creating=liveId.isBlank()
        setupError=""
        val result=try {
            api.post(if(creating)"createShow" else "saveProducts",
                "roomId" to data.getString("roomId"), "liveId" to liveId,
                "title" to title.trim(), "appearSellerId" to presenter.takeIf{it.isNotBlank()},
                "productIds" to org.json.JSONArray(products), "initialProducts" to data.getJSONArray("selected"))
        }catch(e:ApiFailure){
            if(e.status==401){setup=null;throw e}
            setupError=e.message?:"입력 내용을 확인해 주세요."
            return@task
        }catch(e:java.io.IOException){
            setupError="연결이 끊어졌어요. 저장 여부를 목록에서 먼저 확인하세요."
            return@task
        }
        setup=null
        reload()
        if(creating)select(result.getString("liveId")) else notice="방송 상품을 저장했습니다."
    }
    fun logout()=task{
        try{api.post("logout")}finally{api.clear();account=null;qr=null;points=null;section=0;offline=false}
    }
    fun refresh()=task{reload()}
    fun returnHome(){
        leave()
        if(!started)refresh()
    }
    fun select(key:String){
        if(started)return
        notice="";syncedId="";id=key
        title=if(key=="draft")"연습 화면 · 비공개" else account?.getJSONArray("shows")?.objects()?.find{it.getString("id")==key}?.getString("title")?:"예정 방송"
        loaded=-1
        events?.cancel()
        events=viewModelScope.launch{
            var retry=1000L
            while(isActive&&key==id){
                try{
                    api.events(key){kind->
                        if(kind!="applied")launch(Dispatchers.Main){
                            if(key!=id)return@launch
                            if(kind=="end"){returnHome();notice="웹에서 방송을 종료했습니다.";return@launch}
                            try{reload();if(kind=="products")lastSale=0}
                            catch(e:Exception){fail(e)}
                        }
                    }
                    retry=1000
                }catch(e:ApiFailure){
                    if(e.status in listOf(401,403,404)){leave();fail(e);break}
                }catch(_:Exception){if(!isActive)break}
                delay(retry);retry=minOf(15000L,retry*2)
            }
        }
        viewModelScope.launch{try{reload()}catch(e:Exception){fail(e)}}
    }
    private suspend fun reload()=sync.withLock{
        val key=id
        val data=try{api.get(key)}catch(e:ApiFailure){
            if(e.status==404 && key.isNotEmpty() && key==id && !started)leave()
            throw e
        }
        if(key==id){
            offline=false
            account=data;syncedId=key;delta=data.optLong("serverTime")-System.currentTimeMillis()
            applyPoints(data.optJSONObject("points"))
            if(key.isNotEmpty()){
                paused=data.optJSONObject("live")?.optBoolean("paused")?:false
                if(status=="방송 중"){
                    if(data.optJSONObject("lease")?.optBoolean("mine")!=true){
                        stop();notice="기기 연결이 해제되었습니다."
                    }else setCover(paused)
                }
                load()
            }
        }
    }
    private fun load(){
        val draw=renderer?:return
        val data=scene?:return
        val version=account!!.getJSONObject("scene").getInt("revision")
        if(loaded==version)return
        prepare?.cancel()
        prepare=viewModelScope.launch{
            val readyImages=withContext(Dispatchers.IO){runCatching{images.prepare(data)}.getOrNull()}
            if(draw!==renderer)return@launch
            if(readyImages==null){notice="이미지를 불러오지 못했습니다. 이미지 수와 용량을 줄여 주세요.";return@launch}
            draw.design(data,version,delta,readyImages);loaded=version
        }
    }
    fun edit(modify:(JSONObject)->Unit)=task{
        val data=scene?.copyJson()?:return@task
        val key=id
        val version=account!!.getJSONObject("scene").getInt("revision")
        modify(data)
        try{api.post("scene","liveId" to key,"revision" to version,"data" to data)}
        finally{if(key==id)reload()}
    }
    fun choose(design:JSONObject,replace:Boolean)=edit{data->
        val layers=if(replace)org.json.JSONArray() else data.getJSONArray("layers")
        design.getJSONArray("layers").objects().forEach{layers.put(it.copyJson().put("id",UUID.randomUUID().toString()))}
        data.put("layers",layers)
    }
    fun favorite(key:String)=task{
        val data=library!!.copyJson()
        val list=data.getJSONArray("favorites")
        val i=(0 until list.length()).find{list.getString(it)==key}
        if(i!=null)list.remove(i) else list.put(key)
        try{api.post("library","revision" to account!!.getJSONObject("library").getInt("revision"),"data" to data)}
        finally{reload()}
    }
    fun settings(switch:Boolean=false){
        if(switch){front=!front;mirror=front;zoom=1f;ev=0f}
        renderer?.let{it.mirrored=mirror;it.original=original;it.controls(zoom,ev,if(switch)front else null)}
        gain()
    }
    private fun gain(){
        val off=muted||paused||status!="방송 중"
        session?.listAttachedDevices()?.filterIsInstance<AudioDevice>()?.forEach{it.setGain(if(off)0f else 1f)}
    }
    private fun setCover(value:Boolean){renderer?.covered=value;gain()}
    fun openCamera(){
        if(session!=null||id.isBlank()||stopping||started)return
        current=this
        zoom=1f;ev=0f
        try{
            val cfg=BroadcastConfiguration()
            cfg.video.apply{setSize(720,1280);setTargetFramerate(30);setMaxBitrate(3400000);setMinBitrate(550000);setInitialBitrate(2200000);setUseAutoBitrate(true);setKeyframeInterval(2f)}
            cfg.logLevel=BroadcastConfiguration.LogLevel.ERROR
            cfg.autoReconnect.setEnabled(false)
            cfg.mixer.slots=arrayOf(BroadcastConfiguration.Mixer.Slot.with{
                it.setName("studio");it.setMatchCanvasSize(true)
                it.setPreferredVideoInput(Device.Descriptor.DeviceType.USER_IMAGE)
                it.setPreferredAudioInput(Device.Descriptor.DeviceType.MICROPHONE)
                it
            })
            val listener=object:BroadcastSession.Listener(){
                override fun onStateChanged(state:BroadcastSession.State){
                    viewModelScope.launch{
                        if(!started||stopping)return@launch
                        when(state){
                            BroadcastSession.State.CONNECTED->pending?.complete(Unit)
                            BroadcastSession.State.ERROR,BroadcastSession.State.DISCONNECTED->{
                                pending?.completeExceptionally(IllegalStateException())
                                if(status=="방송 중")connect(true)
                            }
                            else->Unit
                        }
                    }
                }
                override fun onError(error:BroadcastException){
                    if(error.isFatal)viewModelScope.launch{
                        pending?.completeExceptionally(IllegalStateException())
                        if(status=="방송 중")connect(true)
                    }
                }
                override fun onNetworkHealthChanged(value:Double){health=(value*100).toInt().coerceIn(0,100)}
            }
            val sdk=BroadcastSession(app,listener,cfg,Presets.Devices.MICROPHONE(app))
            session=sdk
            val source=sdk.createImageInputSource()
            source.setSize(720,1280);source.rotateOnConfigurationChanges(false)
            check(sdk.mixer.bind(source,"studio"))
            sdk.awaitDeviceChanges{if(session===sdk)gain()}
            preview=sdk.getPreviewTextureView(BroadcastConfiguration.AspectMode.FIT)
            val draw=StudioRenderer(app,requireNotNull(source.inputSurface),catalog,images){message,fatal->
                viewModelScope.launch{if(session===sdk){if(fatal)leave();notice=message}}
            }
            renderer=draw;draw.mirrored=mirror;draw.start(front)
            loaded=-1;load()
            tick=viewModelScope.launch{
                val power=app.getSystemService(PowerManager::class.java)
                while(isActive){
                    if(Build.VERSION.SDK_INT>=29){
                        slow=power.currentThermalStatus>=PowerManager.THERMAL_STATUS_MODERATE
                        draw.slow=slow
                        if(power.currentThermalStatus>=PowerManager.THERMAL_STATUS_CRITICAL){
                            leave();notice="기기 발열로 카메라를 종료했습니다.";break
                        }
                    }
                    val now=SystemClock.elapsedRealtime()
                    if(startedAt!=0L)seconds=(now-startedAt)/1000
                    if(draw.ready&&now-draw.lastFrame>8000){
                        leave();notice="영상 입력이 끊겨 종료했습니다.";break
                    }
                    delay(1000)
                }
            }
        }catch(_:Exception){leave();notice="기기에서 송출 카메라를 시작할 수 없습니다."}
    }
    fun start(){
        val draw=renderer?:return
        if(started||stopping||id=="draft"||busy)return
        if(account?.optBoolean("rehearsal")==true){notice="현재 서버는 카메라 연습만 가능합니다.";return}
        if(scene==null||!draw.ready||loaded<0||loaded!=account?.optJSONObject("scene")?.optInt("revision")||session?.isReady!=true){
            notice="카메라와 디자인 준비 후 다시 시도해 주세요.";return
        }
        try{
            app.startForegroundService(service)
            original=false;draw.original=false;notice=""
            connect(false)
        }catch(_:Exception){stop();notice="앱을 화면에 열고 카메라와 마이크 권한을 확인하세요."}
    }
    private fun connect(retry:Boolean){
        val sdk=session?:return
        val key=id
        maintain?.cancel()
        status=if(retry)"재연결 중" else "신호 확인 중"
        setCover(true)
        connect=viewModelScope.launch{
            try{
                withTimeout(55000){
                    val ticket=if(retry){
                        runCatching{sdk.stop()}
                        var result:JSONObject?=null
                        for(attempt in 1..5){
                            delay(2500L*attempt)
                            try{
                                result=api.post("resume","nonce" to token,"liveId" to key);break
                            }catch(e:ApiFailure){if(e.status !in listOf(409,503))throw e}
                            catch(_:java.io.IOException){}
                        }
                        result?:throw ApiFailure(409,"기존 신호가 남아 있어 재연결을 중단합니다.")
                    }else api.post("take","liveId" to key)
                    token=ticket.getString("nonce")
                    while(renderer?.wasCovered!=true)delay(50)
                    val gate=CompletableDeferred<Unit>();pending=gate
                    sdk.start(ticket.getString("endpoint"),ticket.getString("key"))
                    withTimeout(15000){gate.await()}
                    pending=null
                    for(attempt in 1..8){
                        try{
                            api.post("confirm","nonce" to token,"liveId" to key);break
                        }catch(e:ApiFailure){if(e.status!=425||attempt==8)throw e;delay(1500)}
                    }
                    if(startedAt==0L)startedAt=SystemClock.elapsedRealtime()
                    status="방송 중";setCover(paused)
                    if(!retry)warned.clear()
                    lastAck=0;lastSale=0;revision=-1
                    keepAlive()
                }
            }catch(e:Exception){
                if(isActive||e is TimeoutCancellationException){stop();notice=(e as? ApiFailure)?.message?:"송출 연결을 확인할 수 없습니다. PC에서 상태를 확인하세요."}
            }
        }
    }
    private fun keepAlive(){
        maintain=viewModelScope.launch{
            var lastContact=SystemClock.elapsedRealtime()
            while(isActive){
                val now=SystemClock.elapsedRealtime()
                try{
                    val applied=renderer?.applied?:-1
                    if(now-lastAck>24000||applied!=revision||lastAck==0L){
                        val ack=api.post("ack","nonce" to token,"liveId" to id,"revision" to applied)
                        lastContact=now;lastAck=now;revision=applied
                        paused=ack.optBoolean("paused");setCover(paused)
                        applyPoints(ack.optJSONObject("points"))
                        if(ack.optInt("revision")!=loaded)reload()
                    }
                    val config=scene
                    val needsSales=config!=null&&(config.optString("purchase")=="app"||config.getJSONArray("rules").length()>0||
                        config.getJSONArray("layers").objects().any{it.optString("kind") in listOf("list","price","product")})
                    if(needsSales&&!paused&&(now-lastSale>=15000||lastSale==0L)){
                        lastSale=now
                        val data=api.get(id,true)
                        val sticker=data.optString("sticker")
                        if(sticker.isNotEmpty()&&images[sticker]==null)withContext(Dispatchers.IO){runCatching{images.prepareSticker(sticker)}}
                        renderer?.sales(data)
                    }
                }catch(e:ApiFailure){
                    if(e.status in listOf(401,403,404,409)){stop();notice="서버의 방송 상태가 변경되어 종료합니다.";break}
                }catch(_:java.io.IOException){}
                if(now-lastContact>60000){stop();notice="연결이 만료되었습니다. PC에서 종료 상태를 확인하세요.";break}
                delay(1200)
            }
        }
    }
    fun stop(){
        if(stopping||!started)return
        stopping=true
        val key=id;val stamp=token
        token="";pending=null;connect?.cancel();maintain?.cancel()
        status="종료 중";setCover(true)
        runCatching{session?.stop()}
        closeCamera()
        app.stopService(service)
        cleanup.launch{
            if(stamp.isNotBlank())runCatching{api.post("finish","nonce" to stamp,"liveId" to key)}
                .onFailure{notice="휴대폰 송출이 중단되었습니다. PC에서 방송 종료를 확인하세요."}
            stopping=false;status="";startedAt=0;seconds=0
            leave()
            if(account!=null)refresh()
        }
    }
    fun closeCamera(){
        if(started&&!stopping)return
        tick?.cancel();prepare?.cancel();loaded=-1
        val sdk=session
        val draw=renderer
        renderer=null;session=null;preview=null
        if(draw!=null)draw.close{sdk?.release()} else sdk?.release()
        current=null
    }
    fun leave(){
        setup=null
        if(started){stop();return}
        events?.cancel();closeCamera();id="";syncedId="";paused=false;original=false
    }
    override fun onCleared(){leave();super.onCleared()}
}
