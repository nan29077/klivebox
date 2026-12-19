package com.klivebox.klive

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import org.json.JSONObject

private val navy=Color(0xff101d38)
private val blue=Color(0xff0050c8)
private val paper=Color(0xfff4f7fd)
private val soft=Color(0xffe6eeff)

class MainActivity:ComponentActivity(){
    private val model by viewModels<StudioController>()
    private val rights=listOf(Manifest.permission.CAMERA,Manifest.permission.RECORD_AUDIO)
    private fun allowed()=rights.all{checkSelfPermission(it)==PackageManager.PERMISSION_GRANTED}
    override fun onStop(){super.onStop();if(!model.started)model.closeCamera()}
    override fun onResume(){super.onResume();if(model.id.isNotEmpty()&&allowed())model.openCamera()}
    override fun onCreate(savedInstanceState:Bundle?){
        super.onCreate(savedInstanceState)
        setContent{
            val m=model
            val ask=rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()){
                if(allowed())m.openCamera() else m.notice="카메라와 마이크 권한이 필요합니다."
            }
            val permission={
                if(allowed())m.openCamera()
                else ask.launch((rights+if(Build.VERSION.SDK_INT>=33)listOf(Manifest.permission.POST_NOTIFICATIONS) else emptyList()).toTypedArray())
            }
            MaterialTheme(colorScheme=lightColorScheme(primary=blue,onPrimary=Color.White,onSurface=navy,surface=Color.White,background=paper,onBackground=navy)){
                Surface(color=if(m.id.isBlank())paper else navy,contentColor=if(m.id.isBlank())navy else Color.White,modifier=Modifier.fillMaxSize()){
                    Column(Modifier.safeDrawingPadding().imePadding()){
                        if(m.notice.isNotEmpty())Surface(color=Color(0xffffedd8),contentColor=navy,modifier=Modifier.fillMaxWidth().clickable{m.notice=""}){
                            Text(m.notice+"   ×",fontSize=13.sp,modifier=Modifier.padding(12.dp))
                        }
                        if(m.id.isNotBlank()){
                            LaunchedEffect(m.id){permission()}
                            CameraScreen(m,permission)
                        }else Home(m)
                    }
                }
            }
        }
    }
}

@Composable fun Logo(){
    Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
        Image(painterResource(R.drawable.mark),"K 라이브 박스",Modifier.size(44.dp))
        Column{Text("K-LIVE",fontSize=26.sp,fontWeight=FontWeight.Black,color=navy)
            Text("K 라이브 박스   ·   셀러 스튜디오",color=blue,fontSize=12.sp)}
    }
}

@Composable fun Home(m:StudioController){
    val context=LocalContext.current
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(22.dp),verticalArrangement=Arrangement.spacedBy(14.dp)){
        Spacer(Modifier.height(10.dp));Logo()
        if(BuildConfig.DEBUG)Text("개발 기기용 테스트 버전 · v"+BuildConfig.VERSION_NAME,fontSize=12.sp,color=blue)
        if(m.update)OutlinedButton(onClick={runCatching{context.startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(BuildConfig.ORIGIN+"/seller")))}}){Text("새 버전 받기  ↗")}
        if(m.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
        val account=m.account
        val qr=m.qr
        if(qr!=null){
            Text("PC와 번호가 같나요?",fontSize=23.sp,fontWeight=FontWeight.Bold)
            Text(qr.getString("match"),fontSize=38.sp,color=blue,letterSpacing=6.sp,fontWeight=FontWeight.Bold)
            Text("두 화면의 번호가 같을 때만 PC에서 승인하고, 60초 내에 연결을 완료하세요.")
            Button(onClick={m.redeem()},enabled=!m.busy){Text("연결 완료")}
            TextButton(onClick={m.qr=null}){Text("다시 스캔하기")}
        }else if(account==null){
            val scan=rememberLauncherForActivityResult(ScanContract()){it.contents?.let(m::claim)}
            var user by remember{mutableStateOf("")}
            var pass by remember{mutableStateOf("")}
            Spacer(Modifier.height(28.dp))
            Text("셀러 로그인",fontSize=26.sp,fontWeight=FontWeight.Bold)
            Text("PC의 방송 연결 QR을 스캔하면\n방송 선택까지 한 번에 끝나요.",color=Color(0xff526382))
            Button(modifier=Modifier.fillMaxWidth().height(55.dp),enabled=!m.busy,onClick={
                scan.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE).setPrompt("K-LIVE 연결 QR을 비춰 주세요.").setBeepEnabled(false).setOrientationLocked(false))
            }){Text("QR 스캔",fontWeight=FontWeight.Bold)}
            HorizontalDivider(Modifier.padding(vertical=8.dp))
            OutlinedTextField(user,{user=it},label={Text("셀러 이메일")},singleLine=true,keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Email),modifier=Modifier.fillMaxWidth())
            OutlinedTextField(pass,{pass=it},label={Text("비밀번호")},singleLine=true,visualTransformation=PasswordVisualTransformation(),keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Password),modifier=Modifier.fillMaxWidth())
            OutlinedButton(enabled=!m.busy&&user.isNotBlank()&&pass.isNotEmpty(),modifier=Modifier.fillMaxWidth().height(52.dp),onClick={m.login(user,pass);pass=""}){Text("이메일로 로그인")}
        }else{
            Text(account.optString("name")+"님의 방송",fontWeight=FontWeight.Bold,fontSize=24.sp)
            Text("웹에서 만든 자체 송출 예정 방송을 선택하세요.",fontSize=14.sp)
            val list=account.getJSONArray("shows").objects()
            list.forEach{show->
                val available=show.optString("status")=="SCHEDULED"
                Surface(shape=RoundedCornerShape(18.dp),modifier=Modifier.fillMaxWidth().clickable(enabled=available&&!m.busy){m.select(show.getString("id"))}){
                    Column(Modifier.padding(20.dp)){
                        Text(if(available)"예정    ·    방송 준비  →" else "방송 중    ·    기존 송출 유지",color=blue,fontSize=13.sp)
                        Text(show.optString("title"),fontSize=19.sp,fontWeight=FontWeight.Bold)
                        if(!show.isNull("scheduledAt"))runCatching{java.time.Instant.parse(show.getString("scheduledAt")).atZone(java.time.ZoneId.systemDefault()).format(java.time.format.DateTimeFormatter.ofPattern("MM월 dd일  HH:mm"))}.getOrNull()?.let{Text(it)}
                    }
                }
            }
            if(list.none{it.optString("status")=="SCHEDULED"})Text("예정된 방송이 없습니다.",color=Color(0xff526382))
            Button(onClick={m.select("draft")},enabled=!m.busy,modifier=Modifier.fillMaxWidth()){Text("카메라로 연습하기  ·  비공개")}
            Row{TextButton(onClick={m.refresh()}){Text("목록 새로고침")};TextButton(onClick={m.logout()}){Text("로그아웃")}}
        }
    }
}

@Composable private fun Control(text:String,on:Boolean=false,action:()->Unit){
    Surface(shape=RoundedCornerShape(15.dp),color=if(on)blue else soft,
        contentColor=if(on)Color.White else navy,modifier=Modifier.clickable{action()}){
        Text(text,modifier=Modifier.padding(14.dp,11.dp),fontSize=13.sp,fontWeight=FontWeight.SemiBold)
    }
}
@Composable private fun Strip(content:@Composable RowScope.()->Unit){
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal=10.dp,vertical=4.dp),horizontalArrangement=Arrangement.spacedBy(6.dp),verticalAlignment=Alignment.CenterVertically,content=content)
}

@Composable private fun CameraScreen(m:StudioController,permission:()->Unit){
    var confirm by remember{mutableStateOf("")}
    var tab by remember{mutableStateOf("카메라")}
    val exit={if(m.started)confirm="방송 종료" else m.leave()}
    BackHandler{exit()}
    if(confirm.isNotEmpty()){
        val end=confirm=="방송 종료"
        val left=m.minutesLeft
        val pointWarn=if(end)"" else if(m.pointDebt>0)"\n\n자체 송출 포인트 미납 ${"%,d".format(m.pointDebt)}P가 있어 시작할 수 없어요. PC에서 [결제하기]를 눌러 충전을 요청해 주세요."
            else if(left!=null&&left<30)"\n\n지금 포인트로는 약 ${maxOf(0,left)}분만 방송할 수 있어요. 충전하고 시작하시겠어요? 그대로 시작해도 방송 중에는 끊기지 않고, 모자란 만큼은 미납으로 남아요." else ""
        AlertDialog(onDismissRequest={confirm=""},title={Text(confirm)},text={Text((if(end)"현재 휴대폰의 송출과 방송을 종료할까요?" else "같은 채널에서 PRISM·OBS와 동시에 송출할 수 없어요. 다른 기기의 송출이 끝났는지 확인하세요. PC에서 채팅·상품·효과는 계속 관리할 수 있습니다.\n\n신호가 확인되면 방송이 공개되고 포인트가 사용됩니다. 영상 효과는 녹화에도 남습니다.")+pointWarn)},
            dismissButton={TextButton(onClick={confirm=""}){Text("취소")}},
            confirmButton={Button(onClick={confirm="";if(end)m.stop() else m.start()}){Text(if(!end&&left!=null&&left<30&&m.pointDebt<=0)"그대로 시작" else confirm)}})
    }
    Column(Modifier.fillMaxSize()){
        Row(Modifier.fillMaxWidth().padding(horizontal=10.dp),verticalAlignment=Alignment.CenterVertically){
            TextButton(onClick=exit){Text(if(m.started)"종료" else "‹ 목록",color=Color.White)}
            Text(m.title,Modifier.weight(1f),color=Color.White,maxLines=1,fontSize=14.sp)
            if(m.id!="draft")Button(enabled=m.status.isEmpty()||m.status=="방송 중",onClick={confirm=if(m.started)"방송 종료" else "방송 시작"},
                colors=ButtonDefaults.buttonColors(containerColor=if(m.started)Color(0xffbf1742) else blue,contentColor=Color.White,disabledContainerColor=Color(0xff354667),disabledContentColor=Color(0xffe3ebff))){
                Text(if(m.started)"방송 종료" else "방송 시작")
            }
        }
        Box(Modifier.weight(1f).fillMaxWidth(),contentAlignment=Alignment.Center){
            val view=m.preview
            if(view!=null)key(view){AndroidView(factory={view},modifier=Modifier.fillMaxHeight().aspectRatio(9f/16f))}
            else OutlinedButton(onClick=permission){Text("카메라 열기",color=Color.White)}
            val timer="%02d:%02d".format(m.seconds/60,m.seconds%60)
            Text((if(m.paused)"일시 정지" else m.status.ifEmpty{"미리보기"})+
                (if(m.started)"   $timer   ·   신호 ${m.health}%" else "")+(if(m.slow)"   ·   발열 조절" else "")+
                (if(m.pointText.isNotEmpty())"\n${m.pointText}" else ""),
                color=Color.White,fontSize=12.sp,modifier=Modifier.align(Alignment.TopCenter).background(Color(0x99000000),RoundedCornerShape(18.dp)).padding(10.dp,5.dp))
        }
        Strip{
            Control(if(m.front)"전면 → 후면" else "후면 → 전면"){m.settings(true)}
            Control(if(m.muted)"마이크 꺼짐" else "마이크 켜짐",m.muted){m.muted=!m.muted;m.settings()}
            Control("좌우 반전",m.mirror){m.mirror=!m.mirror;m.settings()}
            if(!m.started)Control("원본 비교",m.original){m.original=!m.original;m.settings()}
        }
        Surface(shape=RoundedCornerShape(topStart=22.dp,topEnd=22.dp)){
            Column(Modifier.padding(vertical=6.dp)){
                Strip{listOf("카메라","뷰티","얼굴","색감","텍스트","띠배너","가격표","공지","방송 효과","스티커","연출","보관함","즐겨찾기","적용 중").forEach{s->Control(s,s==tab){tab=s}}}
                val data=m.scene
                if(tab=="카메라"){
                    Tuning("확대",m.zoom,1f..4f,{m.zoom=it;m.settings()})
                    Tuning("노출",m.ev,-1f..1f,{m.ev=it;m.settings()})
                }else if(data!=null)key(tab){Effects(m,tab,data)}
                else TextButton(onClick={m.refresh()}){Text("설정 다시 받기")}
            }
        }
    }
}
@Composable private fun Tuning(name:String,value:Float,range:ClosedFloatingPointRange<Float>,change:(Float)->Unit,done:(()->Unit)?=null){
    Row(Modifier.padding(horizontal=16.dp),verticalAlignment=Alignment.CenterVertically){
        Text(name,fontSize=13.sp,modifier=Modifier.width(64.dp))
        Slider(value,change,valueRange=range,onValueChangeFinished=done,modifier=Modifier.weight(1f))
    }
}
@Composable private fun Effects(m:StudioController,tab:String,data:JSONObject){
    val catalog=m.catalog
    val library=m.library?:return
    val fav=library.getJSONArray("favorites").let{arr->(0 until arr.length()).map{arr.getString(it)}}
    when(tab){
        "뷰티","얼굴","색감"->{
            val field=when(tab){"뷰티"->"beauty";"얼굴"->"face";else->"filter"}
            val names=catalog.getJSONArray(when(tab){"뷰티"->"beautyNames";"얼굴"->"faceNames";else->"colors"})
            Strip{
                for(i in 0 until names.length()){
                    val label=if(tab=="얼굴"&&i>0)catalog.getJSONArray("faceArt").getString(i-1)+" " else ""
                    Control(label+names.getString(i),if(tab=="뷰티")catalog.getJSONArray("presets").getJSONObject(i).similarValues(data.getJSONObject(field)) else data.optInt(field)==i){
                        m.edit{
                            it.put(field,if(tab=="뷰티")catalog.getJSONArray("presets").getJSONObject(i) else i)
                            if(tab=="뷰티")it.put("beautyStrength",100)
                        }
                    }
                }
            }
            if(tab=="뷰티"){
                val keys=catalog.getJSONArray("beautyKeys")
                val labels=catalog.getJSONArray("beautyLabels")
                var selected by remember{mutableIntStateOf(-1)}
                Strip{
                    Control("전체 강도",selected==-1){selected=-1}
                    for(i in 0 until keys.length())Control(labels.getString(i),selected==i){selected=i}
                    Control("볼 색상",selected==-2){selected=-2}
                    Control("입술 색상",selected==-3){selected=-3}
                }
                if(selected<=-2){
                    val key=if(selected==-2)"blushColor" else "lipColor"
                    Strip{
                        listOf("피치" to "#ff946e","로즈" to "#eb415d","코랄" to "#ff7892","베리" to "#be3069","살구" to "#de896e").forEach{(name,color)->
                            Control(name,data.optString(key).equals(color,true)){m.edit{it.put(key,color)}}
                        }
                    }
                }else{
                    val key=if(selected<0)"beautyStrength" else keys.getString(selected)
                    val value=if(selected<0)data.num(key,100.0) else data.getJSONObject("beauty").num(key)
                    var amount by remember(key,value){mutableFloatStateOf(value)}
                    val min=if(key=="tone"||key=="cheekLift")-100f else 0f
                    Tuning(amount.toInt().toString(),amount,min..100f,{amount=it}){
                        m.edit{if(key=="beautyStrength")it.put(key,amount.toInt()) else it.getJSONObject("beauty").put(key,amount.toInt())}
                    }
                }
            }else{
                Strip{Control("상품 원색 보호",data.optBoolean("protect")){m.edit{it.put("protect",!data.getBoolean("protect"))}}}
                if(tab=="색감"){
                    val value=data.num("intensity")
                    var amount by remember(value){mutableFloatStateOf(value)}
                    Tuning("강도 "+amount.toInt(),amount,0f..100f,{amount=it}){m.edit{it.put("intensity",amount.toInt())}}
                }
            }
        }
        "보관함"->Strip{
            val saved=library.getJSONArray("saved").objects()
            if(saved.isEmpty())Text("PC 편집기에서 디자인을 저장해 주세요.")
            saved.forEach{d->Control(d.getString("name")){m.edit{out->val s=d.getJSONObject("scene");s.keys().forEach{out.put(it,s.get(it))}}}}
        }
        "적용 중"->{
            Strip{
                Control("효과 초기화"){m.edit{out->val s=catalog.getJSONObject("blank");s.keys().forEach{out.put(it,s.get(it))}}}
                data.getJSONArray("layers").objects().forEachIndexed{i,l->
                    Control(l.optString("text").ifEmpty{l.optString("kind")}.take(12),!l.optBoolean("hidden")){
                        m.edit{it.getJSONArray("layers").getJSONObject(i).put("hidden",!l.getBoolean("hidden"))}
                    }
                }
            }
        }
        else->Strip{
            val group=catalog.getJSONArray("templates").objects().filter{d->
                if(tab=="즐겨찾기")d.getString("group")+"-"+d.getString("name") in fav else d.getString("group")==tab
            }
            if(group.isEmpty())Text("디자인 옆의 별을 눌러 추가해 주세요.")
            group.forEach{d->
                val name=d.getString("name")
                val key=d.getString("group")+"-"+name
                Control(name){m.choose(d,d.getString("group")=="연출")}
                Control(if(key in fav)"★" else "☆"){m.favorite(key)}
            }
        }
    }
}
private fun JSONObject.similarValues(other:JSONObject)=keys().asSequence().all{getDouble(it)==other.optDouble(it)}
