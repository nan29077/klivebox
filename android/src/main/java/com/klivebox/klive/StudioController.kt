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
    internal val images=Images(app)
    val catalog=JSONObject(app.assets.open("studio.json").bufferedReader().use{it.readText()})
    var account by mutableStateOf<JSONObject?>(null)
    var section by mutableIntStateOf(0)
    var offline by mutableStateOf(false)
    val onAir get() = account?.optJSONObject("live")?.optString("status") == "LIVE" && id == syncedId
    // 이 휴대폰이 쓰던 연결은 남아 있어도 다시 붙을 수 있으므로 다른 기기의 연결만 막는다(2026-12-22)
    val occupied get() = account?.optJSONObject("lease")?.optBoolean("mine") == false && !started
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
    // 영상 서버와 붙어 있는지. 확인을 기다리는 사이 끊긴 것도 놓치지 않는다.
    private var linked=false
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
    fun manageProduct(productId:String, intent:String, price:Long?, applied:(JSONObject)->Unit)=task{
        val data=setup?:return@task
        val selected=data.getJSONArray("selected").objects()
        val row=selected.firstOrNull{it.getString("id")==productId}
        val current=selected.firstOrNull{it.optBoolean("active")}?.getString("id").orEmpty()
        setupError=""
        try {
            val result=api.post("manageProduct",
                "roomId" to data.getString("roomId"), "liveId" to data.getString("liveId"),
                "intent" to intent, "current" to current, "productId" to productId,
                "number" to (row?.optInt("number") ?: 0),
                "previousPrice" to (row?.opt("price") ?: JSONObject.NULL),
                "price" to if(intent=="price" || intent=="priceAndFeature") price ?: JSONObject.NULL else null)
            if(setup===data)applied(result)
        }catch(e:ApiFailure){
            if(e.status==401){setup=null;throw e}
            setupError=e.message?:"상품 변경에 실패했어요."
        }catch(e:java.io.IOException){
            setupError="연결을 확인하고 상품 관리를 다시 열어 주세요."
        }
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
    private fun endedElsewhere(){
        if(started)stop(message="웹에서 방송을 종료했습니다.",resumable=false) else{returnHome();notice="웹에서 방송을 종료했습니다."}
    }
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
                            if(kind=="end"){endedElsewhere();return@launch}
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
                    val lease=data.optJSONObject("lease")
                    if(lease?.optBoolean("mine")==false)stop(message="다른 기기로 연결이 바뀌어 이 휴대폰의 송출을 멈췄어요.",resumable=false)
                    else{
                        // 서버와 잠시 연락이 끊겨 연결 기록이 만료된 것뿐이면 바로 다시 알려 되살린다
                        if(lease==null)lastAck=0
                        setCover(paused)
                    }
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
            val readyImages=withContext(Dispatchers.IO){runCatching{images.prepare(data,catalog)}.getOrNull()}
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
            cfg.video.apply{setSize(720,1280);setTargetFramerate(30);setMaxBitrate(3400000);setMinBitrate(550000);setInitialBitrate(2200000);setUseAutoBitrate(true);setKeyframeInterval(1f)}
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
                            BroadcastSession.State.CONNECTED->{linked=true;pending?.complete(Unit)}
                            BroadcastSession.State.ERROR,BroadcastSession.State.DISCONNECTED->{
                                linked=false
                                pending?.completeExceptionally(IllegalStateException())
                                if(status=="방송 중")connect(true)
                            }
                            else->Unit
                        }
                    }
                }
                override fun onError(error:BroadcastException){
                    if(error.isFatal)viewModelScope.launch{
                        linked=false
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
                viewModelScope.launch{if(session===sdk){if(fatal)leave(message) else notice=message}}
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
                            leave("휴대폰이 뜨거워져 카메라를 껐어요.");break
                        }
                    }
                    val now=SystemClock.elapsedRealtime()
                    if(startedAt!=0L)seconds=(now-startedAt)/1000
                    if(draw.ready&&now-draw.lastFrame>8000){
                        leave("카메라 영상이 들어오지 않아 송출을 멈췄어요.");break
                    }
                    delay(1000)
                }
            }
        }catch(_:Exception){leave("기기에서 송출 카메라를 시작할 수 없습니다.")}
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
        }catch(_:Exception){stop(message="앱을 화면에 열고 카메라와 마이크 권한을 확인하세요.")}
    }
    /** 다시 시도해도 이어질 수 없는 응답(로그인 해제·다른 기기가 이어받음·방송 종료) */
    private fun lost(e:Throwable)=e is ApiFailure&&e.status in listOf(400,401,403,404,410)
    /**
     * 처음 연결은 55초 안에 붙지 않으면 그만둔다.
     * 방송 중에 끊긴 경우(retry)는 셀러가 끝내거나 다른 기기가 이어받을 때까지 계속 다시 붙인다(2026-12-22, 끊김=방송사고 방지).
     */
    private fun connect(retry:Boolean){
        val sdk=session?:return
        val key=id
        maintain?.cancel()
        status=if(retry)"재연결 중" else "신호 확인 중"
        if(retry)notice="인터넷이 끊겨 다시 연결하고 있어요. 방송은 끝나지 않았으니 앱을 켜 두세요."
        setCover(true)
        connect=viewModelScope.launch{
            var again=retry
            var attempt=0
            while(isActive){
                try{
                    if(again){
                        runCatching{sdk.stop()}
                        delay(minOf(10000L,2500L+1500L*attempt));attempt++
                    }
                    withTimeout(55000){open(sdk,key,again)}
                    // 확인을 기다리는 사이 다시 끊겼으면 처음부터 다시 붙인다
                    if(!linked){again=true;continue}
                    if(startedAt==0L){startedAt=SystemClock.elapsedRealtime();warned.clear()}
                    status="방송 중";setCover(paused)
                    if(attempt>0)notice="다시 연결됐어요. 방송이 이어지고 있어요."
                    lastAck=0;lastSale=0;revision=-1
                    keepAlive()
                    return@launch
                }catch(e:Exception){
                    if(!isActive)return@launch
                    pending=null
                    if(!again||lost(e)){
                        stop(message=(e as? ApiFailure)?.message?:"송출 연결을 확인할 수 없습니다. PC에서 상태를 확인하세요.",resumable=false)
                        return@launch
                    }
                }
            }
        }
    }
    private suspend fun open(sdk:BroadcastSession,key:String,retry:Boolean){
        val ticket=if(retry)api.post("resume","nonce" to token,"liveId" to key) else api.post("take","liveId" to key)
        token=ticket.getString("nonce")
        while(renderer?.wasCovered!=true)delay(50)
        val gate=CompletableDeferred<Unit>();pending=gate
        sdk.start(ticket.getString("endpoint"),ticket.getString("key"))
        withTimeout(15000){gate.await()}
        pending=null
        for(attempt in 1..8){
            try{
                api.post("confirm","nonce" to token,"liveId" to key);break
            }catch(e:ApiFailure){if(e.status !in listOf(425,503)||attempt==8)throw e}
            catch(e:java.io.IOException){if(attempt==8)throw e}
            delay(1500)
        }
    }
    private fun keepAlive(){
        maintain=viewModelScope.launch{
            while(isActive){
                val now=SystemClock.elapsedRealtime()
                try{
                    val applied=renderer?.applied?:-1
                    if(now-lastAck>24000||applied!=revision||lastAck==0L){
                        val ack=api.post("ack","nonce" to token,"liveId" to id,"revision" to applied)
                        lastAck=now;revision=applied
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
                    if(e.status in listOf(401,403,404,409)){stop(message="방송 연결 상태가 바뀌어 이 휴대폰의 송출을 멈췄어요. 방송 목록에서 상태를 확인해 주세요.",resumable=false);break}
                }catch(_:java.io.IOException){}
                // 서버와 잠시 연락이 안 돼도 영상이 나가고 있으면 끊지 않는다. 영상이 끊기면 connect(true)가 다시 붙인다.
                delay(1200)
            }
        }
    }
    /**
     * 휴대폰 송출을 멈춘다.
     * end=true는 셀러가 [방송 종료]를 누른 경우뿐이다. 발열·카메라 오류·앱 닫힘 등은 연결만 놓고 방송은 유지한다(2026-12-22).
     */
    fun stop(end:Boolean=false,message:String="",resumable:Boolean=true){
        if(stopping||!started)return
        stopping=true
        val key=id;val stamp=token
        val aired=startedAt!=0L
        token="";pending=null;connect?.cancel();maintain?.cancel()
        status="종료 중";setCover(true)
        runCatching{session?.stop()}
        closeCamera()
        app.stopService(service)
        cleanup.launch{
            var done=stamp.isBlank()
            for(attempt in 1..(if(end)3 else 1)){
                if(done)break
                if(attempt>1)delay(2000)
                try{
                    api.post("finish","nonce" to stamp,"liveId" to key,"end" to end);done=true
                }catch(_:java.io.IOException){}
                catch(e:Exception){if(e !is ApiFailure||e.status<500)break}
            }
            stopping=false;status="";startedAt=0;seconds=0
            leave()
            notice=when{
                end&&!done->"인터넷이 불안정해 방송 종료를 확인하지 못했어요. PC에서 방송이 끝났는지 확인해 주세요."
                end->""
                aired&&resumable->(message+" 방송은 끝나지 않았어요. 목록에서 [송출 연결]을 누르면 이어서 방송할 수 있어요.").trim()
                else->message
            }
            // 안내를 남겨 둔 채 목록만 새로고침한다
            if(account!=null)try{reload()}catch(e:Exception){
                if(e is ApiFailure&&e.status in listOf(401,403))fail(e) else if(e !is CancellationException)offline=true
            }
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
    fun leave(message:String=""){
        setup=null
        if(started){stop(message=message);return}
        events?.cancel();closeCamera();id="";syncedId="";paused=false;original=false
        if(message.isNotEmpty())notice=message
    }
    override fun onCleared(){leave();super.onCleared()}
}
