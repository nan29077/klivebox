package com.klivebox.klive

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.net.toUri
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.VisualTransformation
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
private val soft=Color(0xffe8f1ff)
private val mutedText=Color(0xff506486)
private val edge=Color(0xffdce6f5)
private val panelShape=RoundedCornerShape(20.dp)
private val fieldShape=RoundedCornerShape(14.dp)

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
                        m.setup?.let { ShowForm(m,it) }
                    }
                }
            }
        }
    }
}

@Composable private fun StudioCard(content:@Composable ColumnScope.()->Unit) {
    Surface(Modifier.fillMaxWidth(), shape=panelShape, color=Color.White, border=BorderStroke(1.dp,edge)) {
        Column(Modifier.padding(18.dp), verticalArrangement=Arrangement.spacedBy(12.dp), content=content)
    }
}

@Composable private fun ScanMark() {
    Canvas(Modifier.size(19.dp)) {
        val u = size.width / 9f
        for ((x,y) in listOf(0 to 0, 5 to 0, 0 to 5)) {
            drawRect(blue, Offset(x*u,y*u), Size(4*u,4*u))
            drawRect(Color.White, Offset((x+1)*u,(y+1)*u), Size(2*u,2*u))
        }
        drawRect(blue, Offset(5*u,5*u), Size(2*u,2*u))
        drawRect(blue, Offset(7*u,7*u), Size(2*u,2*u))
        drawRect(blue, Offset(5*u,8*u), Size(u,u))
        drawRect(blue, Offset(8*u,5*u), Size(u,u))
    }
}

@Composable private fun RoomPanel(label:String, title:String, description:String, action:(()->Unit)?=null, enabled:Boolean=true) {
    Box(Modifier.fillMaxWidth().clip(panelShape).background(Brush.linearGradient(listOf(Color(0xff153995),blue,Color(0xff1468e6))))) {
        Canvas(Modifier.matchParentSize()) {
            val center=Offset(size.width*0.96f,size.height*0.08f)
            for (r in listOf(54,85,116)) drawCircle(Color.White.copy(alpha=0.045f),r.dp.toPx(),center)
        }
        Column(Modifier.padding(20.dp), verticalArrangement=Arrangement.spacedBy(8.dp)) {
            Text(label, fontSize=12.sp,fontWeight=FontWeight.Bold,color=Color(0xffdeedff))
            Text(title, fontSize=24.sp,lineHeight=31.sp,fontWeight=FontWeight.ExtraBold,color=Color.White)
            Text(description, fontSize=14.sp,lineHeight=21.sp,color=Color(0xffedf5ff))
            if(action!=null) {
                Spacer(Modifier.height(3.dp))
                Button(onClick=action, enabled=enabled, modifier=Modifier.fillMaxWidth().heightIn(min=50.dp),
                    shape=fieldShape,colors=ButtonDefaults.buttonColors(containerColor=Color.White,contentColor=blue)) {
                    ScanMark()
                    Spacer(Modifier.width(9.dp))
                    Text("QR 스캔",fontWeight=FontWeight.Bold,fontSize=16.sp)
                }
            }
        }
    }
}

@Composable fun Home(m:StudioController) {
    val context=LocalContext.current
    val focus=LocalFocusManager.current
    val account=m.account
    val qr=m.qr
    val scan=rememberLauncherForActivityResult(ScanContract()){it.contents?.let(m::claim)}
    val openScanner = {
        focus.clearFocus()
        scan.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE).setPrompt("방송실의 K-LIVE QR을 비춰 주세요.").setBeepEnabled(false).setOrientationLocked(false))
    }
    BackHandler(enabled=qr!=null) { if(!m.busy) m.qr=null }
    key(account?.optString("roomId"),qr!=null) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal=20.dp,vertical=22.dp),
            verticalArrangement=Arrangement.spacedBy(16.dp)) {
            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)) {
                Image(painterResource(R.drawable.mark),"K 라이브 박스",Modifier.size(44.dp).clip(fieldShape))
                Column(Modifier.weight(1f)) {
                    Text("K-LIVE",fontSize=22.sp,fontWeight=FontWeight.Black,color=navy)
                    Text("라이브 커머스 스튜디오",color=mutedText,fontSize=12.sp)
                }
                if (account!=null) TextButton(onClick={m.logout()},enabled=!m.busy){Text("로그아웃")}
            }
            if(m.update){
                if(account==null) Text("새 버전이 있습니다. 로그인 후 내려받을 수 있어요.",color=blue,fontSize=14.sp)
                else OutlinedButton(enabled=!m.busy,onClick={
                    m.downloadUpdate { url ->
                        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW,url.toUri())) }
                            .onFailure { m.notice="다운로드 링크를 열 수 없습니다. 웹 방송실에서 앱을 받아 주세요." }
                    }
                }){Text("새 버전 받기")}
            }
            if(m.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            when {
                qr!=null -> StudioCard {
                    Text("연결 번호 확인",fontSize=22.sp,fontWeight=FontWeight.Bold)
                    Text("PC 방송실과 아래 번호가 같을 때만 PC에서 승인해 주세요.",color=mutedText,fontSize=14.sp)
                    Surface(color=soft,shape=fieldShape,modifier=Modifier.fillMaxWidth()){
                        Box(contentAlignment=Alignment.Center,modifier=Modifier.padding(vertical=24.dp)){
                            Text(qr.getString("match"),fontSize=32.sp,color=blue,letterSpacing=4.sp,fontWeight=FontWeight.Bold)
                        }
                    }
                    Text("QR 발급 후 60초 안에 연결을 완료해 주세요.",color=mutedText,fontSize=13.sp)
                    Button(onClick={m.redeem()},enabled=!m.busy,shape=fieldShape,modifier=Modifier.fillMaxWidth().heightIn(min=50.dp)){Text("연결 완료")}
                    TextButton(onClick={m.qr=null;openScanner()},enabled=!m.busy,modifier=Modifier.fillMaxWidth()){Text("다시 스캔하기")}
                }
                account==null -> {
                    RoomPanel("모바일 스튜디오","내 방송실에서 시작하세요","아래에서 이메일로 로그인하거나 웹 방송실에 표시된 QR을 스캔하세요.",openScanner,!m.busy)
                    var user by remember{mutableStateOf("")}
                    var pass by remember{mutableStateOf("")}
                    var visible by remember{mutableStateOf(false)}
                    val canLogin=!m.busy && user.isNotBlank() && pass.isNotEmpty()
                    val login={ if(canLogin){focus.clearFocus();m.login(user,pass);pass=""} }
                    StudioCard {
                        Text("셀러 · 파트너 · 에이전시 로그인",fontSize=18.sp,fontWeight=FontWeight.Bold)
                        OutlinedTextField(user,{user=it},label={Text("이메일")},singleLine=true,shape=fieldShape,
                            keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Email,imeAction=ImeAction.Next),modifier=Modifier.fillMaxWidth())
                        OutlinedTextField(pass,{pass=it},label={Text("비밀번호")},singleLine=true,shape=fieldShape,
                            trailingIcon={TextButton(onClick={visible=!visible}){Text(if(visible)"숨김" else "보기",fontSize=12.sp)}},
                            visualTransformation=if(visible) VisualTransformation.None else PasswordVisualTransformation(),
                            keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Password,imeAction=ImeAction.Done),
                            keyboardActions=KeyboardActions(onDone={login()}),modifier=Modifier.fillMaxWidth())
                        Button(enabled=canLogin,onClick=login,shape=fieldShape,modifier=Modifier.fillMaxWidth().heightIn(min=50.dp),
                            colors=ButtonDefaults.buttonColors(disabledContainerColor=soft,disabledContentColor=mutedText)){Text("이메일로 로그인",fontWeight=FontWeight.Bold)}
                    }
                    Text("이메일로 로그인한 운영자는 방송실을 바꿀 수 있어요. QR로 로그인하면 승인한 방송실만 연결됩니다.",color=mutedText,fontSize=13.sp,lineHeight=20.sp)
                }
                else -> {
                    val list=account.getJSONArray("shows").objects()
                    val room=account.optString("roomTitle").ifBlank { account.optString("name") }
                    val next=list.count{it.optString("status")=="SCHEDULED"}
                    RoomPanel(if(room==account.optString("name")) "연결된 방송실" else account.optString("name"),room,
                        "예정 방송 ${next}개   ·   방송 중 ${list.size-next}개")
                    if(account.optBoolean("rehearsal"))Text("미리보기 서버에 연결됐어요. 방송 생성과 카메라 연습은 가능하며 실제 송출은 꺼져 있습니다.",color=mutedText,fontSize=13.sp)
                    val rooms=account.optJSONArray("rooms")?.objects().orEmpty()
                    if(rooms.isNotEmpty()){
                        Text("방송실 선택",fontWeight=FontWeight.Bold,fontSize=15.sp)
                        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                            rooms.take(5).forEach { item ->
                                val current=item.getString("id")==account.getString("roomId")
                                Surface(onClick={m.switchRoom(item.getString("id"))},enabled=!m.busy&&!current,
                                    color=if(current)blue else Color.White,contentColor=if(current)Color.White else navy,
                                    shape=fieldShape,border=BorderStroke(1.dp,if(current)blue else edge),modifier=Modifier.weight(1f)){
                                    Box(Modifier.heightIn(min=48.dp),contentAlignment=Alignment.Center){
                                        Text(item.getInt("number").toString()+"번",fontWeight=FontWeight.Bold)
                                    }
                                }
                            }
                        }
                        if(rooms.size>5) Strip {
                            rooms.drop(5).forEach{item->Control("방송실 "+item.getInt("number"),item.getString("id")==account.getString("roomId")){m.switchRoom(item.getString("id"))}}
                        }
                    }
                    Button(onClick={m.editShow()},enabled=!m.busy,shape=fieldShape,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){
                        Text("＋  새 라이브",fontWeight=FontWeight.Bold)
                    }
                    Row(verticalAlignment=Alignment.CenterVertically) {
                        Text("내 라이브",Modifier.weight(1f),fontSize=19.sp,fontWeight=FontWeight.Bold)
                        TextButton(onClick={m.refresh()},enabled=!m.busy){Text("목록 새로고침")}
                    }
                    if(list.isEmpty()) StudioCard {
                        Text("예정된 방송이 없습니다.",fontSize=17.sp,fontWeight=FontWeight.Bold)
                        Text("새 라이브에서 방송 제목과 상품을 정하고 카메라를 준비하세요.",color=mutedText,fontSize=14.sp)
                    }
                    list.forEach{show->
                        val available=show.optString("status")=="SCHEDULED"
                        val time=runCatching{java.time.Instant.parse(show.getString("scheduledAt")).atZone(java.time.ZoneId.systemDefault()).format(java.time.format.DateTimeFormatter.ofPattern("MM월 dd일  HH:mm"))}.getOrNull()
                        StudioCard {
                            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
                                Text(if(available)"방송 예정" else "방송 중",Modifier.background(if(available)soft else Color(0xffffe4ec),RoundedCornerShape(7.dp)).padding(9.dp,4.dp),
                                    color=if(available)blue else Color(0xffb51349),fontWeight=FontWeight.Bold,fontSize=12.sp)
                                if(time!=null) Text(time,color=mutedText,fontSize=13.sp)
                            }
                            Text(show.optString("title"),fontSize=19.sp,fontWeight=FontWeight.Bold)
                            if(!show.isNull("presenter")) Text("진행  "+show.getString("presenter"),color=mutedText,fontSize=14.sp)
                            OutlinedButton(onClick={m.editShow(show.getString("id"))},enabled=!m.busy,
                                shape=fieldShape,modifier=Modifier.fillMaxWidth().heightIn(min=46.dp)){Text("상품 관리")}
                            if(available) Button(onClick={m.select(show.getString("id"))},enabled=!m.busy,
                                shape=fieldShape,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("방송 준비",fontWeight=FontWeight.Bold)}
                            else Text("기존 송출을 유지하고 있어요.",color=mutedText,fontSize=13.sp)
                        }
                    }
                    OutlinedButton(onClick={m.select("draft")},enabled=!m.busy,shape=fieldShape,border=BorderStroke(1.dp,Color(0xffbad1fb)),
                        modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){Text("카메라로 연습하기  ·  비공개",fontWeight=FontWeight.Bold)}
                }
            }
            if(BuildConfig.DEBUG) Text("테스트 버전  ·  v"+BuildConfig.VERSION_NAME+"\n"+BuildConfig.ORIGIN,Modifier.align(Alignment.CenterHorizontally),fontSize=12.sp,color=mutedText)
        }
    }
}

@Composable private fun ShowForm(m:StudioController,data:JSONObject){
    val creating=data.getString("liveId").isEmpty()
    var title by remember(data){mutableStateOf("")}
    var presenter by remember(data){mutableStateOf("")}
    var search by remember(data){mutableStateOf("")}
    val presenters=remember(data){data.getJSONArray("presenters").objects()}
    val existing=remember(data){data.getJSONArray("selected").objects()}
    val chosen=remember(data){mutableStateListOf<String>().apply{addAll(existing.map{it.getString("id")})}}
    val products=remember(data){
        val all=data.getJSONArray("products").objects()
        val ids=all.map{it.getString("id")}.toSet()
        val missing=existing.filter{it.getString("id") !in ids}.map{it.copyJson().put("unavailable",true)}
        all+missing
    }
    val results=remember(search,products){products.filter{it.getString("name").contains(search.trim(),ignoreCase=true)}}
    val room=m.account?.let{it.optString("roomTitle").ifBlank{it.optString("name")}}.orEmpty()
    Dialog(onDismissRequest={if(!m.busy)m.setup=null},properties=DialogProperties(usePlatformDefaultWidth=false)){
        Surface(color=paper,contentColor=navy,modifier=Modifier.fillMaxSize()){
            Column(Modifier.safeDrawingPadding().imePadding()){
                Row(Modifier.fillMaxWidth().padding(16.dp),verticalAlignment=Alignment.CenterVertically){
                    Column(Modifier.weight(1f)){
                        Text(room,color=blue,fontSize=13.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
                        Text(if(creating)"새 라이브" else "방송 상품 관리",fontSize=22.sp,fontWeight=FontWeight.Bold)
                    }
                    TextButton(onClick={m.setup=null},enabled=!m.busy){Text("닫기")}
                }
                LazyColumn(Modifier.weight(1f).fillMaxWidth(),contentPadding=PaddingValues(horizontal=18.dp,vertical=6.dp),
                    verticalArrangement=Arrangement.spacedBy(10.dp)){
                    if(creating) item {
                        StudioCard {
                            Text("방송 정보",fontWeight=FontWeight.Bold,fontSize=17.sp)
                            OutlinedTextField(title,{if(it.length<=100)title=it},label={Text("라이브 제목")},
                                shape=fieldShape,singleLine=true,modifier=Modifier.fillMaxWidth())
                            if(data.optBoolean("channel")){
                                Text("진행 셀러",fontWeight=FontWeight.Bold,fontSize=14.sp)
                                var expanded by remember{mutableStateOf(false)}
                                Box{
                                    OutlinedButton(onClick={expanded=true},shape=fieldShape,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                                        val selected=presenters.find{it.getString("id")==presenter}
                                        Text(selected?.getString("name")?:"채널 직접 진행",Modifier.weight(1f))
                                        Text("변경  ˅")
                                    }
                                    DropdownMenu(expanded=expanded,onDismissRequest={expanded=false},modifier=Modifier.heightIn(max=320.dp)){
                                        DropdownMenuItem(text={Text("채널 직접 진행")},onClick={presenter="";expanded=false})
                                        presenters.forEach{p->
                                            val busy=p.optBoolean("busy")
                                            DropdownMenuItem(enabled=!busy,text={Text(p.getString("name")+if(busy)" · 방송 중" else "")},
                                                onClick={presenter=p.getString("id");expanded=false})
                                        }
                                    }
                                }
                                if(presenters.isEmpty())Text("선택할 수 있는 소속 셀러가 없습니다.",fontSize=12.sp,color=mutedText)
                            }
                            Text("방송을 시작해야 대문과 시청 화면이 바뀝니다.",fontSize=13.sp,color=mutedText)
                        }
                    }
                    item {
                        Column(verticalArrangement=Arrangement.spacedBy(10.dp)){
                            Text("방송 상품  "+chosen.size+"개 선택",fontWeight=FontWeight.Bold,fontSize=17.sp)
                            OutlinedTextField(search,{search=it},placeholder={Text("상품명으로 검색")},singleLine=true,
                                shape=fieldShape,modifier=Modifier.fillMaxWidth())
                            if(results.isEmpty())Text(if(search.isBlank()) "등록된 방송 상품이 없습니다." else "검색 결과가 없습니다.",color=mutedText)
                        }
                    }
                    items(results,key={it.getString("id")}){product->
                        val id=product.getString("id")
                        val checked=id in chosen
                        val toggle={if(checked)chosen.remove(id) else chosen.add(id)}
                        Surface(color=Color.White,shape=fieldShape,border=BorderStroke(1.dp,if(checked)blue else edge)){
                            Row(Modifier.fillMaxWidth().clickable(enabled=!m.busy){toggle()}.padding(12.dp),verticalAlignment=Alignment.CenterVertically){
                                Checkbox(checked,onCheckedChange=null)
                                Column(Modifier.padding(start=12.dp).weight(1f)){
                                    Text(product.getString("name"),fontSize=15.sp,fontWeight=FontWeight.Bold,color=navy)
                                    Text(if(product.optBoolean("unavailable"))"기존 상품 · 현재 판매 불가" else "%,d원".format(product.optLong("price")),
                                        fontSize=13.sp,color=mutedText)
                                }
                                if(checked)Text((chosen.indexOf(id)+1).toString(),color=blue,fontWeight=FontWeight.Bold)
                            }
                        }
                    }
                }
                if(m.setupError.isNotBlank())Text(m.setupError,color=Color(0xffaf1740),fontSize=13.sp,modifier=Modifier.padding(horizontal=18.dp,vertical=6.dp))
                Button(enabled=!m.busy&&(!creating||title.isNotBlank()),shape=fieldShape,
                    modifier=Modifier.fillMaxWidth().padding(16.dp).heightIn(min=52.dp),
                    onClick={m.saveShow(title,presenter,chosen.toList())}){
                    Text(if(m.busy)"저장 중…" else if(creating)"라이브 만들고 방송 준비" else "상품 저장",fontWeight=FontWeight.Bold)
                }
            }
        }
    }
}

@Composable private fun Control(text:String,on:Boolean=false,action:()->Unit){
    Surface(onClick=action,shape=RoundedCornerShape(12.dp),color=if(on)blue else soft,
        contentColor=if(on)Color.White else navy,modifier=Modifier.heightIn(min=44.dp)){
        Box(contentAlignment=Alignment.Center,modifier=Modifier.padding(horizontal=14.dp,vertical=8.dp)){
            Text(text,fontSize=13.sp,fontWeight=FontWeight.Bold)
        }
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
            if(!m.started) TextButton(onClick=exit){Text("‹ 목록",color=Color.White)}
            Column(Modifier.weight(1f).padding(vertical=8.dp)) {
                val account=m.account
                val room=account?.optString("roomTitle").orEmpty().ifBlank { account?.optString("name").orEmpty() }
                Text(room,color=Color(0xff9bc4ff),maxLines=1,overflow=TextOverflow.Ellipsis,fontSize=12.sp)
                Text(m.title,color=Color.White,maxLines=2,overflow=TextOverflow.Ellipsis,fontWeight=FontWeight.Bold,fontSize=15.sp)
            }
            if(m.id!="draft" && m.account?.optBoolean("rehearsal")==true) Text("연습 전용",color=Color.White,fontSize=13.sp)
            else if(m.id!="draft")Button(shape=fieldShape,enabled=(m.status.isEmpty() && m.preview!=null && m.scene!=null)||m.status=="방송 중",onClick={confirm=if(m.started)"방송 종료" else "방송 시작"},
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
            if(m.id!="draft")Control("상품 관리"){m.editShow(m.id)}
            if(!m.started)Control("원본 비교",m.original){m.original=!m.original;m.settings()}
        }
        Surface(shape=RoundedCornerShape(topStart=22.dp,topEnd=22.dp)){
            Column(Modifier.heightIn(max=320.dp).verticalScroll(rememberScrollState()).padding(vertical=6.dp)){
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
