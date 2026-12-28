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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.*
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import kotlinx.coroutines.delay
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.lazy.LazyRow
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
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
    private var resumed by mutableStateOf(false)
    override fun onPause(){resumed=false;super.onPause()}
    override fun onStop(){super.onStop();if(!model.started)model.closeCamera()}
    override fun onResume(){
        super.onResume()
        resumed=true
        if(model.id.isNotEmpty()&&allowed())model.openCamera() else model.syncHome()
    }
    override fun onCreate(savedInstanceState:Bundle?){
        super.onCreate(savedInstanceState)
        setContent{
            val m=model
            LaunchedEffect(resumed, m.id, m.account!=null) {
                while(resumed && m.id.isEmpty() && m.account!=null){
                    delay(20000)
                    m.syncHome()
                }
            }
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

@Composable private fun BackButton(onClick:()->Unit, enabled:Boolean=true) {
    IconButton(onClick=onClick, enabled=enabled) {
        Icon(Icons.AutoMirrored.Outlined.ArrowBack,"뒤로가기")
    }
}

@Composable private fun Home(m:StudioController) {
    val context=LocalContext.current
    val focus=LocalFocusManager.current
    val account=m.account
    val qr=m.qr
    val scan=rememberLauncherForActivityResult(ScanContract()){it.contents?.let(m::claim)}
    val openScanner = {
        focus.clearFocus()
        scan.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE).setPrompt("방송실의 K-LIVE QR을 비춰 주세요.").setBeepEnabled(false).setOrientationLocked(false))
    }
    val back={ if(!m.busy){ if(m.qr!=null)m.qr=null else m.section=0; m.notice="" } }
    val subpage=qr!=null || m.section!=0
    BackHandler(enabled=subpage){back()}
    val homeScroll=rememberScrollState()
    val accountScroll=rememberScrollState()
    LaunchedEffect(account?.optString("roomId")){homeScroll.scrollTo(0)}
    var logout by remember { mutableStateOf(false) }
    if(logout)AlertDialog(onDismissRequest={logout=false},title={Text("로그아웃할까요?")},
        text={Text("다시 연결하려면 이메일 로그인 또는 방송실 QR 인증이 필요해요.")},
        confirmButton={TextButton(onClick={logout=false;m.logout()}){Text("로그아웃")}},
        dismissButton={TextButton(onClick={logout=false}){Text("취소")}})
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(start=if(subpage)4.dp else 18.dp,end=8.dp).heightIn(min=62.dp),
            verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(9.dp)) {
            if(subpage)BackButton(back,!m.busy)
            else Image(painterResource(R.drawable.mark),"K 라이브 박스",Modifier.size(36.dp).clip(RoundedCornerShape(11.dp)))
            Text(when{qr!=null->"방송실 연결";m.section==1->"내 계정";else->"K-LIVE"},
                Modifier.weight(1f),fontSize=21.sp,fontWeight=FontWeight.Black,letterSpacing=(-0.5).sp)
            if(account!=null&&!subpage)IconButton(enabled=!m.busy,onClick=m::refresh){
                Icon(Icons.Outlined.Refresh,"목록 새로고침",tint=blue)
            }
            if(account==null && qr==null) Text("모바일 스튜디오",Modifier.padding(end=10.dp),color=mutedText,fontSize=13.sp)
        }
        if(m.busy)LinearProgressIndicator(Modifier.fillMaxWidth().height(2.dp))
        if(m.offline&&account!=null)Surface(onClick=m::refresh,color=Color(0xffffedd8),modifier=Modifier.fillMaxWidth()){
            Text("연결 확인 필요   ·   다시 시도",fontSize=13.sp,modifier=Modifier.padding(12.dp))
        }
        val scroll=when { qr!=null -> rememberScrollState(); m.section==1 -> accountScroll; else -> homeScroll }
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll).padding(start=18.dp,end=18.dp,top=6.dp,bottom=24.dp),
            verticalArrangement=Arrangement.spacedBy(14.dp)) {
            if(m.update && qr==null){
                if(account==null) Text("새 버전이 있습니다. 로그인 후 내려받을 수 있어요.",color=blue,fontSize=14.sp)
                else OutlinedButton(enabled=!m.busy,onClick={
                    m.downloadUpdate { url ->
                        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW,url.toUri())) }
                            .onFailure { m.notice="다운로드를 열 브라우저를 확인해 주세요." }
                    }
                }){Text("새 버전 받기")}
            }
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
                    RoomPanel("방송실 빠른 연결","QR로 방송실 열기","웹에서 만든 방송의 연결 QR을 스캔하세요.",openScanner,!m.busy)
                    var user by remember{mutableStateOf("")}
                    var pass by remember{mutableStateOf("")}
                    var visible by remember{mutableStateOf(false)}
                    val canLogin=!m.busy && user.isNotBlank() && pass.isNotEmpty()
                    val login={ if(canLogin){focus.clearFocus();m.login(user,pass);pass=""} }
                    StudioCard {
                        Text("이메일 로그인",fontSize=18.sp,fontWeight=FontWeight.Bold)
                        OutlinedTextField(user,{user=it},label={Text("이메일")},leadingIcon={Icon(Icons.Outlined.Email,null)},singleLine=true,shape=fieldShape,
                            keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Email,imeAction=ImeAction.Next),modifier=Modifier.fillMaxWidth())
                        OutlinedTextField(pass,{pass=it},label={Text("비밀번호")},leadingIcon={Icon(Icons.Outlined.Lock,null)},singleLine=true,shape=fieldShape,
                            trailingIcon={TextButton(onClick={visible=!visible}){Text(if(visible)"숨김" else "보기",fontSize=12.sp)}},
                            visualTransformation=if(visible) VisualTransformation.None else PasswordVisualTransformation(),
                            keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Password,imeAction=ImeAction.Done),
                            keyboardActions=KeyboardActions(onDone={login()}),modifier=Modifier.fillMaxWidth())
                        Button(enabled=canLogin,onClick=login,shape=fieldShape,modifier=Modifier.fillMaxWidth().heightIn(min=50.dp),
                            colors=ButtonDefaults.buttonColors(disabledContainerColor=soft,disabledContentColor=mutedText)){Text("이메일로 로그인",fontWeight=FontWeight.Bold)}
                    }
                    Text("셀러·파트너·에이전시 계정으로 로그인하세요. QR로 연결하면 승인한 방송실만 열려요.",color=mutedText,fontSize=13.sp,lineHeight=20.sp)
                }
                m.section==1 -> {
                    StudioCard {
                        Text("연결 정보",fontSize=19.sp,fontWeight=FontWeight.Bold)
                        Text(account.optString("name"),fontWeight=FontWeight.Bold,color=blue)
                        Text(if(account.has("rooms"))"운영자 계정  ·  방송실 전환 가능" else "현재 방송실에 연결됨",
                            color=mutedText,fontSize=14.sp)
                        Text("K-LIVE  v"+BuildConfig.VERSION_NAME,fontSize=13.sp,color=mutedText)
                        Text(BuildConfig.ORIGIN,fontSize=12.sp,color=mutedText)
                    }
                    StudioCard {
                        Text("방송실 연결 방법",fontSize=17.sp,fontWeight=FontWeight.Bold)
                        Text("웹에서 방송 카드의 송출 설정을 열고 연결 QR을 만드세요. 아래 QR 연결을 눌러 스캔한 뒤 양쪽의 번호가 같을 때만 승인하세요.",fontSize=14.sp,lineHeight=22.sp,color=mutedText)
                        Text("QR로 연결하면 해당 방송실만 열려요. 다른 방으로 이동하려면 다시 스캔하거나 운영자 이메일로 로그인하세요.",fontSize=13.sp,color=mutedText)
                    }
                    OutlinedButton(onClick={logout=true},enabled=!m.busy,shape=fieldShape,modifier=Modifier.fillMaxWidth().heightIn(min=50.dp)){Text("로그아웃")}
                }
                else -> RoomHome(m,account)
            }
            if(BuildConfig.DEBUG && account==null && qr==null)Text("테스트 버전  ·  v"+BuildConfig.VERSION_NAME+"\n"+BuildConfig.ORIGIN,
                Modifier.align(Alignment.CenterHorizontally),fontSize=12.sp,color=mutedText)
        }
        if(account!=null && qr==null) NavigationBar(containerColor=Color.White,tonalElevation=0.dp,windowInsets=WindowInsets(0,0,0,0)) {
            val colors=NavigationBarItemDefaults.colors(selectedIconColor=blue,selectedTextColor=blue,indicatorColor=soft,
                unselectedTextColor=mutedText,unselectedIconColor=mutedText)
            NavigationBarItem(selected=m.section==0,onClick={m.section=0;m.syncHome()},icon={Icon(Icons.Outlined.Home,null)},label={Text("방송실")},colors=colors)
            NavigationBarItem(selected=false,enabled=!m.busy,onClick=openScanner,icon={ScanMark()},label={Text("QR 연결")},colors=colors)
            NavigationBarItem(selected=m.section==1,onClick={m.section=1},icon={Icon(Icons.Outlined.Person,null)},label={Text("내 계정")},colors=colors)
        }
    }
}

@Composable private fun RoomHome(m:StudioController,account:JSONObject) {
    val list=account.getJSONArray("shows").objects().sortedByDescending{it.optString("status")=="LIVE"}
    val rooms=account.optJSONArray("rooms")?.objects().orEmpty()
    val current=rooms.find{it.getString("id")==account.getString("roomId")}
    val name=account.optString("name")
    val label=current?.let{"방송실 "+it.getInt("number")} ?: "내 방송실"
    val title=account.optString("roomTitle").ifBlank{name}
    val active=list.count{it.optString("status")=="LIVE"}
    RoomPanel(if(name==title)label else "$label  ·  $name",title,"방송 중 $active   /   예정 ${list.size-active}")
    if(rooms.isNotEmpty()){
        rooms.chunked(5).forEach{group->
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                group.forEach { item ->
                    val selected=item==current
                    Surface(onClick={m.switchRoom(item.getString("id"))},enabled=!m.busy&&!selected,
                        color=if(selected)blue else Color.White,contentColor=if(selected)Color.White else navy,
                        shape=fieldShape,border=BorderStroke(1.dp,if(selected)blue else edge),modifier=Modifier.weight(1f)){
                        Box(Modifier.heightIn(min=48.dp),contentAlignment=Alignment.Center){
                            Text(item.getInt("number").toString()+"번",fontWeight=FontWeight.Bold)
                            if(item.optBoolean("live"))Canvas(Modifier.align(Alignment.TopEnd).padding(7.dp).size(7.dp).semantics{contentDescription="방송 중"}){
                                drawCircle(Color(0xffff4977))
                            }
                        }
                    }
                }
                repeat(5-group.size){Spacer(Modifier.weight(1f))}
            }
        }
    }
    if(account.optBoolean("rehearsal")){
        Row(horizontalArrangement=Arrangement.spacedBy(7.dp)){
            Icon(Icons.Outlined.Info,null,tint=blue,modifier=Modifier.size(18.dp))
            Text("현재 서버에서는 K-LIVE 카메라 연습과 상품 관리만 가능해요. 실제 송출은 지원하지 않아요.",color=mutedText,fontSize=13.sp,lineHeight=19.sp)
        }
    }
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
        Text("내 라이브",Modifier.weight(1f),fontSize=19.sp,fontWeight=FontWeight.ExtraBold)
        Button(onClick={m.editShow()},enabled=!m.busy,shape=fieldShape,contentPadding=PaddingValues(horizontal=14.dp),modifier=Modifier.heightIn(min=46.dp)){
            Icon(Icons.Outlined.Add,null,Modifier.size(18.dp))
            Text(" 새 라이브",fontWeight=FontWeight.Bold)
        }
    }
    if(list.isEmpty())StudioCard{
        Text("아직 방송이 없어요",fontSize=17.sp,fontWeight=FontWeight.Bold)
        Text("새 라이브를 만들거나 웹에서 만든 방송실의 QR을 스캔하세요.",color=mutedText,fontSize=14.sp)
    }
    list.forEach { show-> key(show.getString("id")){ ShowCard(m,show,account) } }
    OutlinedButton(onClick={m.select("draft")},enabled=!m.busy,shape=fieldShape,border=BorderStroke(1.dp,edge),
        modifier=Modifier.fillMaxWidth().heightIn(min=50.dp)){
        Icon(Icons.Outlined.PlayArrow,null); Text("  카메라 연습  ·  비공개",fontWeight=FontWeight.Bold)
    }
}

@Composable private fun ShowCard(m:StudioController,show:JSONObject,account:JSONObject) {
    val id=show.getString("id")
    val live=show.optString("status")=="LIVE"
    val platform=show.optString("platform","")
    val direct=platform=="IVS"
    val rehearsal=account.optBoolean("rehearsal")
    val time=runCatching{java.time.Instant.parse(show.getString(if(live)"startedAt" else "scheduledAt")).atZone(java.time.ZoneId.systemDefault())
        .format(java.time.format.DateTimeFormatter.ofPattern("MM.dd  HH:mm"))}.getOrNull()
    var confirm by remember{mutableStateOf(false)}
    if(confirm)AlertDialog(onDismissRequest={confirm=false},title={Text("자체 송출로 전환할까요?")},
        text={Text("이 방송의 제목, 상품, 시청 주소는 그대로 유지돼요. 이후에는 K-LIVE 또는 PRISM·OBS로 송출하며 송출 시 포인트가 차감됩니다. 외부 링크 방식으로 되돌릴 수 없어요.")},
        confirmButton={TextButton(onClick={confirm=false;m.connectDirect(id)}){Text("전환하고 카메라 열기")}},
        dismissButton={TextButton(onClick={confirm=false}){Text("취소")}})
    StudioCard {
        Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
            Text(if(live)"방송 중" else "예정",Modifier.background(if(live)Color(0xffffe4ec) else soft,RoundedCornerShape(7.dp)).padding(9.dp,4.dp),
                color=if(live)Color(0xffb51349) else blue,fontWeight=FontWeight.Bold,fontSize=12.sp)
            Text(when{direct->"자체 송출"; platform=="YOUTUBE"->"YouTube";platform.isBlank()||platform=="null"->"링크 대기";else->platform},
                Modifier.weight(1f),color=mutedText,fontSize=13.sp)
            if(time!=null) Text(time,color=mutedText,fontSize=12.sp)
        }
        Text(show.optString("title"),fontSize=20.sp,lineHeight=26.sp,fontWeight=FontWeight.Bold)
        if(!show.isNull("presenter")) Text("진행  "+show.getString("presenter"),color=mutedText,fontSize=14.sp)
        if(!direct) Text(if(platform=="YOUTUBE" || show.optBoolean("canConnect"))"웹의 송출 설정에서 PRISM·OBS용 서버 주소와 유튜브 키를 확인하세요."
            else "외부 방송입니다. 해당 서비스에서 영상을 송출하세요.",color=mutedText,fontSize=13.sp,lineHeight=20.sp)
        else if(m.occupied)Text("이미 연결된 기기가 있어요. 기존 송출이 끝나면 다시 연결할 수 있어요.",color=mutedText,fontSize=13.sp)
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
            OutlinedButton(onClick={m.editShow(id)},enabled=!m.busy,shape=fieldShape,contentPadding=PaddingValues(horizontal=8.dp),
                modifier=Modifier.weight(1f).heightIn(min=48.dp)){Text("상품 관리")}
            if(direct)Button(onClick={m.select(id)},enabled=!m.busy,shape=fieldShape,contentPadding=PaddingValues(horizontal=8.dp),
                modifier=Modifier.weight(1.25f).heightIn(min=48.dp)){
                Text(when{rehearsal||m.occupied->"카메라 준비";live->"송출 연결";else->"방송 준비"},fontWeight=FontWeight.Bold)
            } else if(show.optBoolean("canConnect")&&!rehearsal)Button(onClick={confirm=true},enabled=!m.busy,shape=fieldShape,
                contentPadding=PaddingValues(horizontal=8.dp),modifier=Modifier.weight(1.3f).heightIn(min=48.dp)){
                Text("자체 송출 전환",fontWeight=FontWeight.Bold)
            }
        }
    }
}

@Composable private fun ShowForm(m:StudioController,data:JSONObject){
    val creating=data.getString("liveId").isEmpty()
    var title by remember(data){mutableStateOf("")}
    var presenter by remember(data){mutableStateOf("")}
    var search by remember(data){mutableStateOf("")}
    val presenters=remember(data){data.getJSONArray("presenters").objects()}
    val live=data.optBoolean("isLive")
    var existing by remember(data){mutableStateOf(data.getJSONArray("selected").objects())}
    var filter by remember(data){mutableStateOf("전체")}
    var editing by remember(data){mutableStateOf<JSONObject?>(null)}
    var price by remember(data){mutableStateOf("")}
    var message by remember(data){mutableStateOf("")}
    val listState=androidx.compose.foundation.lazy.rememberLazyListState()
    LaunchedEffect(search,filter){listState.scrollToItem(0)}
    val chosen=remember(data){mutableStateListOf<String>().apply{addAll(existing.map{it.getString("id")})}}
    val products=remember(data){
        val all=data.getJSONArray("products").objects()
        val ids=all.map{it.getString("id")}.toSet()
        val missing=existing.filter{it.getString("id") !in ids}.map{it.copyJson().put("unavailable",true)}
        all+missing
    }
    val saved=remember(existing){existing.associateBy{it.getString("id")}}
    val numbers=chosen.withIndex().associate{it.value to it.index+1}
    val term=search.trim()
    val number=Regex("""#?\s*(\d+)\s*번?""").matchEntire(term)?.groupValues?.get(1)
    val results=products.filter{item->
        val id=item.getString("id")
        val row=saved[id]
        val matches=if(number!=null) numbers[id]!=null && numbers[id]==number.toIntOrNull()
            else item.getString("name").contains(term,ignoreCase=true)
        matches && when(filter){
            "소개 중" -> row?.optBoolean("active")==true
            "지난 상품" -> row!=null && !row.optBoolean("active") && !row.isNull("pastRank")
            else -> true
        }
    }.sortedBy{item->
        val id=item.getString("id")
        if(filter=="지난 상품") saved[id]?.optInt("pastRank") else numbers[id] ?: Int.MAX_VALUE
    }
    fun applyProduct(item:JSONObject,intent:String){
        val id=item.getString("id")
        val pricing=intent=="price" || intent=="priceAndFeature"
        val amount=if(pricing)price.toLongOrNull() else null
        if(pricing && price.isNotBlank() && (amount==null || amount<=0)){
            m.setupError="특가를 해제하려면 입력값을 지워 주세요."
            return
        }
        message=""
        m.manageProduct(id,intent,amount){result->
            val active=result.getString("current")
            val updated=existing.map{it.copyJson()}.toMutableList()
            if(id !in saved){
                updated.add(payload("id" to id,"visible" to true,"name" to item.getString("name"),
                    "number" to result.getInt("number"),"basePrice" to item.optLong("price")))
                if(id !in chosen)chosen.add(id)
            }
            val switched=existing.firstOrNull{it.optBoolean("active")}?.getString("id").orEmpty()!=active
            for(row in updated){
                val key=row.getString("id")
                if(switched){
                    if(row.optBoolean("active"))row.put("pastRank",0)
                    else if(!row.isNull("pastRank"))row.put("pastRank",row.getInt("pastRank")+1)
                }
                row.put("active",key==active)
                if(key==id)row.put("price",result.opt("price")?:JSONObject.NULL)
            }
            data.put("selected",org.json.JSONArray(updated))
            existing=updated
            editing=null
            message=when(intent){
                "price" -> "방송 특가를 저장했어요."
                "stop" -> "소개를 종료했어요."
                else -> result.getInt("number").toString()+"번 상품을 소개하고 있어요."
            }
        }
    }
    val room=m.account?.let{it.optString("roomTitle").ifBlank{it.optString("name")}}.orEmpty()
    var discard by remember(data){mutableStateOf(false)}
    val close={
        if(!m.busy){
            val dirty=title.isNotBlank() || presenter.isNotEmpty() || chosen.toList()!=existing.map{it.getString("id")}
            if(dirty)discard=true else m.setup=null
        }
    }
    Dialog(onDismissRequest=close,properties=DialogProperties(usePlatformDefaultWidth=false)){
        editing?.let{item->
            val row=saved[item.getString("id")]
            val closePrice={if(!m.busy){editing=null;m.setupError=""}}
            AlertDialog(onDismissRequest=closePrice,title={Text("가격 수정")},text={
                Column(verticalArrangement=Arrangement.spacedBy(10.dp)){
                    Text(item.getString("name"),fontWeight=FontWeight.Bold)
                    val base=row?.optLong("basePrice")?:item.optLong("price")
                    Text("판매가 %,d원".format(base)+" · 현재 특가 "+if(row==null || row.isNull("price"))"없음" else "%,d원".format(row.getLong("price")),fontSize=13.sp)
                    OutlinedTextField(price,{price=it.filter(Char::isDigit).take(10);m.setupError=""},enabled=!m.busy,
                        label={Text("방송 특가 (원)")},singleLine=true,keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number))
                    Text("판매가보다 낮게 입력하세요. 비워 두면 특가가 해제됩니다.",fontSize=13.sp)
                    if(m.setupError.isNotEmpty())Text(m.setupError,color=Color(0xffaf1740))
                }
            },confirmButton={
                if(row?.optBoolean("visible")!=false)Button(enabled=!m.busy,onClick={applyProduct(item,"priceAndFeature")}){
                    Text(if(row==null)"저장하고 방송에 추가·소개" else "저장 후 바로 소개")
                }
                if(row!=null)OutlinedButton(enabled=!m.busy,onClick={applyProduct(item,"price")}){Text("가격 저장")}
            },dismissButton={TextButton(enabled=!m.busy,onClick=closePrice){Text("취소")}})
        }
        if(discard)AlertDialog(onDismissRequest={discard=false},title={Text("변경 내용을 버릴까요?")},
            text={Text("지금 나가면 작성 중인 내용은 저장되지 않아요.")},
            dismissButton={TextButton(onClick={discard=false}){Text("계속 작성")}},
            confirmButton={TextButton(onClick={m.setup=null}){Text("나가기")}})
        Surface(color=paper,contentColor=navy,modifier=Modifier.fillMaxSize()){
            Column(Modifier.safeDrawingPadding().imePadding()){
                Row(Modifier.fillMaxWidth().padding(start=4.dp,end=14.dp,top=10.dp,bottom=10.dp),verticalAlignment=Alignment.CenterVertically){
                    BackButton(close,!m.busy)
                    Column(Modifier.weight(1f)){
                        Text(room,color=blue,fontSize=13.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
                        Text(if(creating)"새 라이브" else "방송 상품 관리",fontSize=22.sp,fontWeight=FontWeight.Bold)
                    }
                    Text("${chosen.size}개 선택",color=blue,fontSize=13.sp,fontWeight=FontWeight.Bold)
                }
                Column(Modifier.padding(horizontal=16.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                    OutlinedTextField(search,{search=it},placeholder={Text("상품명 또는 상품번호 검색",fontSize=14.sp)},singleLine=true,
                        leadingIcon={Icon(Icons.Outlined.Search,null)},trailingIcon={if(search.isNotEmpty())IconButton(onClick={search=""}){Icon(Icons.Outlined.Close,"검색어 지우기")}},
                        shape=fieldShape,modifier=Modifier.fillMaxWidth())
                    if(live)Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                        listOf("전체","소개 중","지난 상품").forEach{label->
                            FilterChip(selected=filter==label,onClick={filter=label},label={Text(label)})
                        }
                    }
                    if(message.isNotEmpty() && m.setupError.isBlank())Text(message,color=blue,fontSize=13.sp)
                }
                LazyColumn(Modifier.weight(1f).fillMaxWidth(),state=listState,contentPadding=PaddingValues(horizontal=18.dp,vertical=6.dp),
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
                    if(results.isEmpty())item{Text("검색 결과가 없습니다.",color=mutedText)}
                    items(results,key={it.getString("id")}){product->
                        val id=product.getString("id")
                        val row=saved[id]
                        val checked=id in numbers
                        val active=live && row?.optBoolean("active")==true
                        val shown=row?.optBoolean("visible")!=false
                        Surface(color=if(active)soft else Color.White,shape=fieldShape,border=BorderStroke(1.dp,if(checked)blue else edge)){
                            Column(Modifier.padding(10.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                                Row(Modifier.fillMaxWidth().clickable(enabled=!m.busy){if(checked)chosen.remove(id) else chosen.add(id)},verticalAlignment=Alignment.CenterVertically){
                                    Checkbox(checked,onCheckedChange=null)
                                    Column(Modifier.padding(start=10.dp).weight(1f)){
                                        Text((numbers[id]?.let{"#"+it+"  "}?:"")+product.getString("name"),fontSize=15.sp,fontWeight=FontWeight.Bold,color=navy)
                                        Text(if(product.optBoolean("unavailable"))"기존 상품 · 현재 판매 불가" else "판매가 %,d원".format(product.optLong("price")),
                                            fontSize=13.sp,color=mutedText)
                                        if(row!=null && !row.isNull("price"))Text("방송 특가 %,d원".format(row.getLong("price")),color=blue,fontSize=13.sp)
                                        if(!shown)Text("노출 꺼짐",color=mutedText,fontSize=12.sp)
                                    }
                                }
                                if(live && (row==null || checked))Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                                    OutlinedButton(modifier=Modifier.weight(1f),enabled=!m.busy,shape=fieldShape,
                                        contentPadding=PaddingValues(horizontal=6.dp),onClick={
                                            price=if(row==null || row.isNull("price"))"" else row.getLong("price").toString()
                                            editing=product;m.setupError=""
                                        }){Text("가격 수정",fontSize=13.sp)}
                                    Button(modifier=Modifier.weight(1f),enabled=!m.busy && shown,shape=fieldShape,
                                        contentPadding=PaddingValues(horizontal=6.dp),onClick={applyProduct(product,if(active)"stop" else "feature")}){
                                        Text(if(active)"소개 종료" else if(row==null)"추가 후 소개" else "지금 소개",fontSize=13.sp)
                                    }
                                }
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

private val LocalThumbLoader = staticCompositionLocalOf<Images> { error("미리보기 이미지 로더가 필요합니다.") }

@Composable private fun ArtThumb(src:String){
    val loader=LocalThumbLoader.current
    val image by produceState<android.graphics.Bitmap?>(null,src){
        value=null
        value=withContext(Dispatchers.IO){loader.thumbnail(src)}
    }
    Box(Modifier.size(42.dp),contentAlignment=Alignment.Center){
        image?.let{ Image(it.asImageBitmap(),null,Modifier.fillMaxSize()) }
    }
}

@Composable private fun Control(text:String,on:Boolean=false,art:String="",action:()->Unit){
    Surface(onClick=action,shape=RoundedCornerShape(12.dp),color=if(on)blue else soft,
        contentColor=if(on)Color.White else navy,modifier=Modifier.heightIn(min=44.dp)){
        Column(horizontalAlignment=Alignment.CenterHorizontally,modifier=Modifier.padding(horizontal=12.dp,vertical=6.dp)){
            if(art.isNotEmpty())ArtThumb(art)
            Text(text,fontSize=13.sp,fontWeight=FontWeight.Bold)
        }
    }
}
@Composable private fun Strip(content:@Composable RowScope.()->Unit){
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal=10.dp,vertical=4.dp),horizontalArrangement=Arrangement.spacedBy(6.dp),verticalAlignment=Alignment.CenterVertically,content=content)
}

@Composable private fun CameraScreen(m:StudioController,permission:()->Unit){
    var confirm by remember{mutableStateOf("")}
    var tab by remember{mutableStateOf("")}
    val exit={
        if(tab.isNotEmpty())tab=""
        else if(m.started)confirm="방송 종료"
        else if(!m.busy)m.returnHome()
    }
    BackHandler{exit()}
    if(confirm.isNotEmpty()){
        val end=confirm=="방송 종료"
        val left=m.minutesLeft
        val pointWarn=if(end)"" else if(m.pointDebt>0)"\n\n자체 송출 포인트 미납 ${"%,d".format(m.pointDebt)}P가 있어 시작할 수 없어요. PC에서 [결제하기]를 눌러 충전을 요청해 주세요."
            else if(left!=null&&left<30)"\n\n지금 포인트로는 약 ${maxOf(0,left)}분만 방송할 수 있어요. 충전하고 시작하시겠어요? 그대로 시작해도 방송 중에는 끊기지 않고, 모자란 만큼은 미납으로 남아요." else ""
        AlertDialog(onDismissRequest={confirm=""},title={Text(confirm)},text={Text((if(end)"현재 휴대폰의 송출과 방송을 종료할까요?" else if(m.onAir)"이미 공개된 방송에 이 휴대폰의 영상과 소리를 연결합니다. 기존 송출이 있으면 연결하지 않습니다. 송출 시 포인트가 차감돼요." else "같은 채널에서 PRISM·OBS와 동시에 송출할 수 없어요. 다른 기기의 송출이 끝났는지 확인하세요. PC에서 채팅·상품·효과는 계속 관리할 수 있습니다.\n\n신호가 확인되면 방송이 공개되고 포인트가 사용됩니다. 영상 효과는 녹화에도 남습니다.")+pointWarn)},
            dismissButton={TextButton(onClick={confirm=""}){Text("취소")}},
            confirmButton={Button(onClick={confirm="";if(end)m.stop(end=true) else m.start()}){Text(if(!end&&left!=null&&left<30&&m.pointDebt<=0)"그대로 시작" else confirm)}})
    }
    Column(Modifier.fillMaxSize()){
        Row(Modifier.fillMaxWidth().padding(horizontal=10.dp),verticalAlignment=Alignment.CenterVertically){
            BackButton(exit,!m.busy && m.status!="종료 중")
            Column(Modifier.weight(1f).padding(vertical=8.dp)) {
                val account=m.account
                val room=account?.optString("roomTitle").orEmpty().ifBlank { account?.optString("name").orEmpty() }
                Text(room,color=Color(0xff9bc4ff),maxLines=1,overflow=TextOverflow.Ellipsis,fontSize=12.sp)
                Text(m.title,color=Color.White,maxLines=2,overflow=TextOverflow.Ellipsis,fontWeight=FontWeight.Bold,fontSize=15.sp)
            }
            if(m.id=="draft" || m.account?.optBoolean("rehearsal")==true) Text("연습 전용",color=Color.White,fontSize=13.sp)
            else if(m.occupied)TextButton(onClick=m::refresh){Text("연결 확인",color=Color.White)}
            else if(m.id!="draft")Button(shape=fieldShape,enabled=(!m.busy && m.status.isEmpty() && m.preview!=null && m.scene!=null)||m.status in listOf("방송 중","재연결 중"),onClick={confirm=if(m.started)"방송 종료" else if(m.onAir)"송출 연결" else "방송 시작"},
                colors=ButtonDefaults.buttonColors(containerColor=if(m.started)Color(0xffbf1742) else blue,contentColor=Color.White,disabledContainerColor=Color(0xff354667),disabledContentColor=Color(0xffe3ebff))){
                Text(if(m.started)"방송 종료" else if(m.onAir)"송출 연결" else "방송 시작")
            }
        }
        Box(Modifier.weight(1f).fillMaxWidth(),contentAlignment=Alignment.Center){
            val view=m.preview
            if(view!=null)key(view){AndroidView(factory={view},modifier=Modifier.aspectRatio(9f/16f))}
            else {
                if(!m.started){
                    val context=LocalContext.current
                    val photo by produceState<android.graphics.Bitmap?>(null){
                        value=withContext(Dispatchers.IO){
                            context.assets.open("preview/klive-host.webp").use{android.graphics.BitmapFactory.decodeStream(it)}
                        }
                    }
                    photo?.let{Image(it.asImageBitmap(),"쇼호스트 예시",Modifier.aspectRatio(9f/16f))}
                }
                Button(onClick=permission,modifier=Modifier.align(Alignment.BottomCenter).padding(14.dp)){
                    Text(if(m.started)"카메라 열기" else "예시 사진 · 카메라 열기")
                }
            }
            val timer="%02d:%02d".format(m.seconds/60,m.seconds%60)
            Text((if(m.paused)"일시 정지" else m.status.ifEmpty{"미리보기"})+
                (if(m.started)"   $timer   ·   신호 ${m.health}%" else "")+(if(m.slow)"   ·   발열 조절" else "")+
                (if(m.pointText.isNotEmpty())"\n${m.pointText}" else ""),
                color=Color.White,fontSize=12.sp,modifier=Modifier.align(Alignment.TopCenter).background(Color(0x99000000),RoundedCornerShape(18.dp)).padding(10.dp,5.dp))
        }
        if(m.occupied) Text("다른 기기의 연결이 끝나면 연결 확인을 누르세요.",color=Color.White,fontSize=13.sp,modifier=Modifier.padding(12.dp))
        Strip{
            Control(if(tab.isEmpty())"효과 열기" else "효과 닫기",tab.isNotEmpty()){tab=if(tab.isEmpty())"카메라" else ""}
            Control(if(m.front)"전면 → 후면" else "후면 → 전면"){m.settings(true)}
            Control(if(m.muted)"마이크 꺼짐" else "마이크 켜짐",m.muted){m.muted=!m.muted;m.settings()}
            Control("좌우 반전",m.mirror){m.mirror=!m.mirror;m.settings()}
            if(m.id!="draft")Control("상품 관리"){m.editShow(m.id)}
            if(!m.started)Control("원본 비교",m.original){m.original=!m.original;m.settings()}
        }
        if(tab.isNotEmpty())Surface(shape=RoundedCornerShape(topStart=22.dp,topEnd=22.dp)){
            Column(Modifier.heightIn(max=320.dp).verticalScroll(rememberScrollState()).padding(vertical=6.dp)){
                Strip{listOf("카메라","뷰티","얼굴","색감","텍스트","띠배너","가격표","공지","방송 효과","스티커","연출","판매 알림","보관함","즐겨찾기","적용 중").forEach{s->Control(s,s==tab){tab=s}}}
                val data=m.scene
                if(tab=="카메라"){
                    TextButton(onClick={m.zoom=1f;m.ev=0f;m.settings()},modifier=Modifier.align(Alignment.End)){Text("확대·노출 초기화")}
                    Tuning("확대",m.zoom,1f..4f,{m.zoom=it;m.settings()})
                    Tuning("노출",m.ev,-1f..1f,{m.ev=it;m.settings()})
                }else if(data!=null)key(tab){CompositionLocalProvider(LocalThumbLoader provides m.images){Effects(m,tab,data)}}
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
            LazyRow(contentPadding=PaddingValues(horizontal=10.dp),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                items(names.length()){i->
                    val art=if(tab=="얼굴")catalog.faceParts(i).firstOrNull()?.getString("src").orEmpty() else ""
                    Control(names.getString(i),if(tab=="뷰티")catalog.getJSONArray("presets").getJSONObject(i).similarValues(data.getJSONObject(field)) else data.optInt(field)==i,art){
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
        "판매 알림"->{
            Strip{
                listOf("web" to "웹 설정 유지","app" to "앱 영상에 합성","external" to "외부 소스만").forEach{(mode,label)->
                    Control(label,data.optString("purchase")==mode){m.edit{it.put("purchase",mode)}}
                }
            }
            Text("영상에 합성한 구매 정보는 녹화본에도 남습니다.",modifier=Modifier.padding(12.dp))
            Strip{
                data.getJSONArray("rules").objects().forEach{rule->
                    ArtThumb(alertImage(rule.optString("art")))
                    Text(rule.getString("trigger")+" · "+rule.getString("text"))
                }
            }
        }
        "보관함"->Strip{
            val saved=library.getJSONArray("saved").objects()
            if(saved.isEmpty())Text("PC 편집기에서 디자인을 저장해 주세요.")
            saved.forEach{d->Control(d.getString("name"),art=catalog.thumbnail(d.getJSONObject("scene"))){m.edit{out->val s=d.getJSONObject("scene");s.keys().forEach{out.put(it,s.get(it))}}}}
        }
        "적용 중"->{
            Strip{
                Control("효과 초기화"){m.edit{out->val s=catalog.getJSONObject("blank");s.keys().forEach{out.put(it,s.get(it))}}}
                data.getJSONArray("layers").objects().forEachIndexed{i,l->
                    Control(l.optString("text").ifEmpty{l.optString("kind")}.take(12),!l.optBoolean("hidden"),l.optString("src").ifEmpty{catalog.particle(l)}){
                        m.edit{it.getJSONArray("layers").getJSONObject(i).put("hidden",!l.getBoolean("hidden"))}
                    }
                }
            }
        }
        else->LazyRow(contentPadding=PaddingValues(horizontal=10.dp),horizontalArrangement=Arrangement.spacedBy(6.dp),verticalAlignment=Alignment.CenterVertically){
            val group=catalog.getJSONArray("templates").objects().filter{d->
                if(tab=="즐겨찾기")d.getString("group")+"-"+d.getString("name") in fav else d.getString("group")==tab
            }
            if(group.isEmpty())item{Text("디자인 옆의 별을 눌러 추가해 주세요.")}
            items(group){d->
                val name=d.getString("name")
                val key=d.getString("group")+"-"+name
                Row(verticalAlignment=Alignment.CenterVertically){
                    Control(name,art=catalog.thumbnail(d)){m.choose(d,d.getString("group")=="연출")}
                    Control(if(key in fav)"★" else "☆"){m.favorite(key)}
                }
            }
        }
    }
}
private fun JSONObject.similarValues(other:JSONObject)=keys().asSequence().all{getDouble(it)==other.optDouble(it)}
