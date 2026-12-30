import React,{useEffect,useMemo,useState}from'react';
import{Search,MapPin,SlidersHorizontal,Plus,Heart,MessageCircle,UserRound,LogIn,LogOut,Home,ShieldCheck,ArrowRight,X,Menu,CheckCircle2,Send,ChevronDown,Settings as SettingsIcon,Bell,LockKeyhole,Eye,Palette,Database,CircleHelp,ChevronRight,Smartphone,UserCog,Sun,Moon}from'lucide-react';
import { io } from 'socket.io-client';
import adminData from './vn.json';
import { createIdentity, restoreIdentity, saveDeviceIdentity, loadDeviceIdentity, encryptForRecipients, decryptForUser } from './crypto.js';
const API=(import.meta.env.VITE_API_URL||'/api').replace(/\/$/,'');
const money=n=>new Intl.NumberFormat('vi-VN').format(n)+'đ';
const token=()=>localStorage.getItem('rm_token');
async function call(path,opts={}){const r=await fetch(API+path,{...opts,cache:opts.cache||'no-store',headers:{'Content-Type':'application/json',...(token()?{Authorization:'Bearer '+token()}:{}),...(opts.headers||{})}});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'Có lỗi xảy ra');return d}
const cryptoBootstrapTasks=new Map();
// Cache khóa công khai trong phiên để không gọi API cho mỗi tin nhắn.
const peerKeyCache=new Map();

// Dùng trực tiếp bộ dữ liệu vn.json đã cung cấp; không gọi API ngoài.
const adminProvinces=adminData.data.province;
const adminWards=adminData.data.ward;
// Sắp xếp tỉnh/thành phố theo bảng chữ cái tiếng Việt
const sortedProvinces = [...adminProvinces].sort((a, b) =>
  (a.name_local || '').localeCompare(
    b.name_local || '',
    'vi',
    { sensitivity: 'base' }
  )
);

const demo=[
{id:1,title:'Tìm một bạn nữ ở ghép, phòng thoáng mát',description:'Phòng sạch sẽ, có máy lạnh, máy giặt dùng chung. Mình đi làm giờ hành chính, ưu tiên bạn gọn gàng và tôn trọng không gian chung.',city:'TP. Hồ Chí Minh',district:'Bình Thạnh',price:2200000,gender_preference:'Nữ',move_in:'Có thể vào ngay',room_type:'Phòng riêng trong căn hộ',owner_name:'Minh Anh',user_id:1},
{id:2,title:'Cần tìm bạn nam ở chung gần đại học',description:'Nhà có bếp, chỗ để xe và wifi. Chi phí điện nước chia theo thực tế. Phù hợp sinh viên hoặc người đi làm.',city:'TP. Hồ Chí Minh',district:'Gò Vấp',price:1600000,gender_preference:'Nam',move_in:'01/01/2027',room_type:'Ở ghép',owner_name:'Quốc Bảo',user_id:2},
{id:3,title:'Tìm bạn ở ghép căn hộ 2 phòng ngủ',description:'Căn hộ an ninh, có thang máy và ban công. Mong muốn tìm bạn lịch sự, không hút thuốc trong nhà.',city:'TP. Hồ Chí Minh',district:'Thủ Đức',price:3000000,gender_preference:'Không yêu cầu',move_in:'Tháng 1/2027',room_type:'Căn hộ',owner_name:'Thảo Vy',user_id:3}
];
function App(){
const [items,setItems]=useState(demo);
const [query,setQuery]=useState('');

 const [selectedProvinceName,setSelectedProvinceName]=useState('');
 const [selectedWardName,setSelectedWardName]=useState('');

 const [provinceSearch,setProvinceSearch]=useState('');
 const [provinceDropdown,setProvinceDropdown]=useState(false);

 const [gender,setGender]=useState('Tất cả');
 const [budget,setBudget]=useState('all');
 const [page,setPage]=useState('home'); const [settingsTab,setSettingsTab]=useState('account');
 const [settingsPrefs,setSettingsPrefs]=useState(()=>{try{return JSON.parse(localStorage.getItem('rm_settings_prefs')||'{"messageNotifications":true,"marketingNotifications":false,"profileVisibility":true}') }catch{return {messageNotifications:true,marketingNotifications:false,profileVisibility:true}}});
 const [user,setUser]=useState(null),[modal,setModal]=useState(''),[selected,setSelected]=useState(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [authForm,setAuthForm]=useState({name:'',email:'',password:''}),[listing,setListing]=useState({title:'',description:'',city:'',district:'',price:'',gender_preference:'Không yêu cầu',move_in:'',room_type:'Ở ghép'});
const selectedProvince = adminProvinces.find(
  p => p.name_local === listing.city
);

// Lấy và sắp xếp phường/xã theo tỉnh đã chọn
const availableWards = adminWards
  .filter(w => String(w.parent_id) === String(selectedProvince?.id))
  .sort((a, b) =>
    (a.name_local || '').localeCompare(
      b.name_local || '',
      'vi',
      { sensitivity: 'base' }
    )
  );
  // Tỉnh/thành được chọn trong bộ lọc trang chủ
const selectedSearchProvince = adminProvinces.find(
  p => p.name_local === selectedProvinceName
);

// Chỉ lấy xã/phường thuộc tỉnh/thành đang chọn
const searchWards = selectedSearchProvince
  ? adminWards
      .filter(
        w => String(w.parent_id) === String(selectedSearchProvince.id)
      )
      .sort((a, b) =>
        (a.name_local || '').localeCompare(
          b.name_local || '',
          'vi',
          { sensitivity: 'base' }
        )
      )
  : [];

// Tìm tỉnh/thành theo từ khóa người dùng nhập
const filteredProvinces = sortedProvinces.filter(p =>
  (p.name_local || '')
    .toLowerCase()
    .includes(provinceSearch.trim().toLowerCase())
);
 const [profile,setProfile]=useState({name:'',phone:'',gender:'',occupation:'',bio:'',habits:''}),[messages,setMessages]=useState([]),[messageText,setMessageText]=useState(''),[conversations,setConversations]=useState([]),[inboxBusy,setInboxBusy]=useState(false),[unreadCount,setUnreadCount]=useState(0);
 const [cryptoIdentity,setCryptoIdentity]=useState(null),[cryptoRecord,setCryptoRecord]=useState(null),[recoveryKeyDisplay,setRecoveryKeyDisplay]=useState(''),[recoveryInput,setRecoveryInput]=useState(''),[cryptoBusy,setCryptoBusy]=useState(false),[recoveryKeyConfirmed,setRecoveryKeyConfirmed]=useState(false);
 useEffect(()=>{load();if(token())call('/auth/me').then(d=>{setUser(d.user);call('/unread-count').then(x=>setUnreadCount(x.count||0)).catch(()=>{});bootstrapCrypto(d.user).catch(e=>flash(e.message));}).catch(()=>localStorage.removeItem('rm_token'))},[]);
 useEffect(()=>{localStorage.setItem('rm_settings_prefs',JSON.stringify(settingsPrefs))},[settingsPrefs]);
 useEffect(()=>{if(!user)return;const timer=setInterval(()=>{call('/unread-count').then(d=>setUnreadCount(d.count||0)).catch(()=>{});if(page==='inbox')loadConversations()},60000);return()=>clearInterval(timer)},[user?.id,page]);
 useEffect(()=>{
  if(!user||!cryptoIdentity)return;
  const socket=io(import.meta.env.VITE_SOCKET_URL||'http://localhost:4000',{auth:{token:token()}});
  socket.on('connect_error',err=>console.error('Socket.IO:',err.message));
  socket.on('new_message',async({message,sender_name})=>{
   if(!message)return;
   const isOpen=selected?.user_id===message.sender_id;
   // Chỉ cập nhật nội dung khung chat đang mở (nếu đúng người gửi).
   if(isOpen){
    try{
     const senderKeys=await getPeerKeys(message.sender_id);
     const display_body=await decryptForUser(message.body,{...message,current_user_id:user.id},cryptoIdentity,senderKeys.sign_public_key);
     setMessages(prev=>prev.some(m=>m.id===message.id)?prev:[...prev,{...message,display_body}]);
    }catch(e){console.error('[RoomMate receive]',e);setMessages(prev=>prev.some(m=>m.id===message.id)?prev:[...prev,{...message,display_body:'🔒 Không thể giải mã hoặc xác minh tin nhắn'}]);}
   }
   // Cập nhật đúng một hội thoại trong state, không tải lại cả danh sách.
   setConversations(prev=>{
    const existing=prev.find(c=>c.other_user_id===message.sender_id);
    const updated={
     other_user_id:message.sender_id,
     other_name:existing?.other_name||sender_name||'Thành viên RoomMate',
     last_message:message.is_e2ee?'🔒 Tin nhắn được mã hóa':message.body,
     last_sender_id:message.sender_id,
     updated_at:message.created_at,
     unread_count:isOpen?0:(existing?.unread_count||0)+1
    };
    return [updated,...prev.filter(c=>c.other_user_id!==message.sender_id)]
     .sort((a,b)=>new Date(b.updated_at)-new Date(a.updated_at));
   });
   // Chỉ tăng tổng chưa đọc khi người nhận chưa mở cuộc trò chuyện này.
   if(!isOpen)setUnreadCount(count=>count+1);
  });
  return()=>socket.disconnect();
 },[user?.id,selected?.user_id,page,!!cryptoIdentity]);
 async function bootstrapCrypto(account){
  if(!account?.id)throw new Error('Không xác định được ID tài khoản để thiết lập E2EE.');
  if(cryptoBootstrapTasks.has(account.id))return cryptoBootstrapTasks.get(account.id);
  const task=(async()=>{
   console.info('[RoomMate E2EE] Bước 1: kiểm tra khóa hiện có');
   const d=await call('/crypto/keys/me');
   if(d.keys){
    setCryptoRecord(d.keys);
    try {
     const deviceIdentity = await loadDeviceIdentity(account.id, d.keys);
     if (deviceIdentity) { setCryptoIdentity(deviceIdentity); setModal(current => current === 'e2ee_unlock' ? '' : current); console.info('[RoomMate E2EE] Đã mở khóa bằng khóa được lưu trên thiết bị này.'); return; }
    } catch (error) { console.warn('[RoomMate E2EE] Không đọc được khóa trên thiết bị:', error); }
    console.info('[RoomMate E2EE] Thiết bị mới hoặc chưa có khóa cục bộ; cần Recovery Key một lần.');
    setRecoveryInput('');setModal('e2ee_unlock');return;
   }
   console.info('[RoomMate E2EE] Bước 2: tạo bộ khóa mới');
   const created=await createIdentity();
   if(!created?.record||!created?.recoveryKey||!created?.identity)throw new Error('Không tạo được bộ khóa hoặc Recovery Key.');
   console.info('[RoomMate E2EE] Bước 3: lưu bản sao lưu khóa đã mã hóa');
   await call('/crypto/keys',{method:'POST',body:JSON.stringify(created.record)});
   console.info('[RoomMate E2EE] Bước 4: mở cửa sổ lưu Recovery Key');
   setCryptoIdentity(created.identity);
   try { await saveDeviceIdentity(account.id, created.identity); } catch (error) { console.warn('[RoomMate E2EE] Không lưu được khóa trên thiết bị:', error); }
   setRecoveryKeyConfirmed(false);setRecoveryKeyDisplay(created.recoveryKey);setModal('e2ee_setup');
  })();
  cryptoBootstrapTasks.set(account.id,task);
  try{return await task}catch(error){console.error('[RoomMate E2EE] Thiết lập thất bại:',error);flash('Không thể thiết lập Recovery Key: '+(error?.message||'Lỗi không xác định'));throw error}finally{cryptoBootstrapTasks.delete(account.id)}
 }
 async function unlockCrypto(e){
  e.preventDefault();if(!cryptoRecord)return;setCryptoBusy(true);
  try{const identity=await restoreIdentity(cryptoRecord,recoveryInput);setCryptoIdentity(identity);try{await saveDeviceIdentity(user.id,identity)}catch(saveError){console.warn('[RoomMate E2EE] Không lưu được khóa trên thiết bị:',saveError);flash('Đã mở khóa, nhưng trình duyệt không lưu được khóa cho lần sau.')}setRecoveryInput('');setModal('');if(!cryptoIdentity)flash('Đã mở khóa E2EE. Thiết bị này sẽ tự mở khóa ở lần đăng nhập sau.');}
  catch(err){flash(err.message)}finally{setCryptoBusy(false)}
 }
 async function getPeerKeys(userId){
  if(peerKeyCache.has(userId))return peerKeyCache.get(userId);
  const task=(async()=>{
   const result=await call('/crypto/keys/'+userId);
   const keys=result?.keys;
   if(!keys?.box_public_key||!keys?.sign_public_key)throw new Error('Tài khoản người nhận chưa có bộ khóa E2EE. Hãy yêu cầu họ đăng nhập và thiết lập mã hóa trước.');
   const pin=JSON.stringify({box_public_key:keys.box_public_key,sign_public_key:keys.sign_public_key});
   const pinName='rm_keypin_'+userId;
   const previous=localStorage.getItem(pinName);
   if(previous&&previous!==pin)throw new Error('Khóa bảo mật của người này đã thay đổi. Cần xác minh danh tính trước khi tiếp tục.');
   if(!previous)localStorage.setItem(pinName,pin);
   return keys;
  })();
  peerKeyCache.set(userId,task);
  try{return await task}catch(error){peerKeyCache.delete(userId);throw error}
 }
 async function decodeMessages(rows){
  if(!cryptoIdentity)return rows.map(m=>({...m,display_body:m.is_e2ee?'🔒 Hãy mở khóa E2EE để đọc tin nhắn':m.body}));
  const keyCache=new Map();
  return Promise.all(rows.map(async m=>{
   if(!m.is_e2ee)return {...m,display_body:m.body};
   try{
    let senderKeys;
    if(m.sender_id===user.id)senderKeys={sign_public_key:cryptoIdentity.signPublicKey};
    else {if(!keyCache.has(m.sender_id))keyCache.set(m.sender_id,getPeerKeys(m.sender_id));senderKeys=await keyCache.get(m.sender_id);}
    const display_body=await decryptForUser(m.body,{...m,current_user_id:user.id},cryptoIdentity,senderKeys.sign_public_key);
    return {...m,display_body};
   }catch{return {...m,display_body:'🔒 Không thể giải mã hoặc xác minh tin nhắn'};}
  }));
 }
 async function load(){try{const d=await call('/listings');setItems(d.items)}catch{}}
 async function loadConversations(){
  if(!user)return;
  setInboxBusy(true);
  try{const d=await call('/conversations');setConversations(d.conversations||[]);const u=await call('/unread-count');setUnreadCount(u.count||0)}
  catch(e){flash(e.message)}
  finally{setInboxBusy(false)}
 }
 async function openConversation(c){
  setSelected({user_id:c.other_user_id,owner_name:c.other_name,title:c.listing_title||'Cuộc trò chuyện'});
  setMessages([]);
  try{
   const [d,u]=await Promise.all([call('/messages/'+c.other_user_id),call('/unread-count')]);
   setMessages(await decodeMessages(d.messages||[]));
   setUnreadCount(u.count||0);
   setConversations(prev=>prev.map(x=>x.other_user_id===c.other_user_id?{...x,unread_count:0}:x));
  }catch(e){setMessages([]);flash(e.message)}
 }

 const filtered = useMemo(() => {
  return items.filter(x => {
    const keywordMatch =
      `${x.title || ''} ${x.description || ''} ${x.district || ''} ${x.city || ''}`
        .toLowerCase()
        .includes(query.trim().toLowerCase());

    // Lọc theo tỉnh/thành
    const provinceMatch =
      !selectedProvinceName ||
      x.city === selectedProvinceName;

    // Lọc theo xã/phường
    const wardMatch =
      !selectedWardName ||
      x.district === selectedWardName;

    // Lọc giới tính
    const genderMatch =
      gender === 'Tất cả' ||
      x.gender_preference === gender ||
      x.gender_preference === 'Không yêu cầu';

    // Lọc ngân sách
    const budgetMatch =
      budget === 'all' ||
      (budget === 'under2' && x.price < 2000000) ||
      (budget === '2to3' &&
        x.price >= 2000000 &&
        x.price <= 3000000) ||
      (budget === 'over3' && x.price > 3000000);

    return (
      keywordMatch &&
      provinceMatch &&
      wardMatch &&
      genderMatch &&
      budgetMatch
    );
  });
}, [
  items,
  query,
  selectedProvinceName,
  selectedWardName,
  gender,
  budget
]);
 function flash(s){setNotice(s);setTimeout(()=>setNotice(''),3200)}
 function downloadRecoveryKey(){
    if(!recoveryKeyDisplay){
      flash('Không tìm thấy Recovery Key để tải xuống.');
      return;
    }
    const content =
      'RoomMate - Recovery Key\\n\\n' +
      recoveryKeyDisplay +
      '\\n\\nHãy lưu khóa này ở nơi an toàn. Không chia sẻ cho bất kỳ ai.';
    const blob = new Blob([content], {type:'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'RoomMate-Recovery-Key.txt';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  async function submitAuth(e){e.preventDefault();setBusy(true);try{const d=await call('/auth/'+modal,{method:'POST',body:JSON.stringify(authForm)});localStorage.setItem('rm_token',d.token);setUser(d.user);setModal('');flash('Chào mừng bạn đến với RoomMate!');await bootstrapCrypto(d.user)}catch(e){console.error('[RoomMate auth/E2EE]',e);flash(e.message)}finally{setBusy(false)}}
 async function submitListing(e){e.preventDefault();if(!user){setModal('login');return}setBusy(true);try{await call('/listings',{method:'POST',body:JSON.stringify({...listing,price:Number(listing.price)})});setModal('');setListing({title:'',description:'',city:'',district:'',price:'',gender_preference:'Không yêu cầu',move_in:'',room_type:'Ở ghép'});await load();setPage('home');flash('Tin đăng đã được tạo!')}catch(e){flash(e.message)}finally{setBusy(false)}}
 async function openProfile(){if(!user){setModal('login');return}try{const d=await call('/profile/me');setProfile({...d.profile,name:d.profile.name||''})}catch{}setModal('profile')}
 async function openSettings(){if(!user){setModal('login');return}try{const d=await call('/profile/me');if(d.profile)setProfile({...d.profile,name:d.profile.name||''})}catch(e){flash(e.message)}setSettingsTab('account');setPage('settings')}
 function updateSetting(key,value){setSettingsPrefs(prev=>({...prev,[key]:value}))}
 async function saveProfile(e){e.preventDefault();try{await call('/profile/me',{method:'PUT',body:JSON.stringify(profile)});setUser({...user,name:profile.name});setModal('');flash('Đã cập nhật hồ sơ.')}catch(e){flash(e.message)}}
 async function openChat(item){if(!user){setModal('login');return}if(item.user_id===user.id){flash('Đây là tin đăng của bạn.');return}setSelected(item);try{const d=await call('/messages/'+item.user_id);setMessages(await decodeMessages(d.messages||[]))}catch{setMessages([])}setModal('chat')}
 async function sendMessage(e){
  e.preventDefault();
  const body=messageText.trim();
  if(!body)return;
  if(!cryptoIdentity){flash('Hãy mở khóa E2EE trước khi gửi tin nhắn.');return}
  if(!selected?.user_id){flash('Không tìm thấy người nhận tin nhắn.');return}
  const receiverId=selected.user_id;
  const tempId='pending-'+Date.now()+'-'+Math.random().toString(36).slice(2);
  const optimistic={id:tempId,sender_id:user.id,receiver_id:receiverId,body:'',display_body:body,is_e2ee:true,created_at:new Date().toISOString(),_pending:true};
  setMessages(prev=>[...prev,optimistic]);
  setMessageText('');
  try{
   const recipient=await getPeerKeys(receiverId);
   const encryptedBody=await encryptForRecipients(body,user.id,receiverId,cryptoIdentity,recipient.box_public_key);
   const d=await call('/messages',{method:'POST',body:JSON.stringify({receiver_id:receiverId,body:encryptedBody,is_e2ee:true})});
   const sent={...(d.message||{}),display_body:body,is_e2ee:true};
   setMessages(prev=>prev.map(m=>m.id===tempId?sent:m));
   setConversations(prev=>{
    const existing=prev.find(c=>c.other_user_id===receiverId);
    const updated={other_user_id:receiverId,other_name:existing?.other_name||selected.owner_name||'Thành viên RoomMate',last_message:'🔒 Tin nhắn được mã hóa',last_sender_id:user.id,updated_at:sent.created_at||optimistic.created_at,unread_count:existing?.unread_count||0};
    return [updated,...prev.filter(c=>c.other_user_id!==receiverId)].sort((a,b)=>new Date(b.updated_at)-new Date(a.updated_at));
   });
  }catch(e){
   setMessages(prev=>prev.filter(m=>m.id!==tempId));
   setMessageText(body);
   console.error('[RoomMate Send E2EE]',e);
   flash(e.message||'Không thể gửi tin nhắn.');
  }
 }
 return <div className="min-h-screen bg-[#f7f8f6] text-slate-800">
 <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/90 backdrop-blur"><div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4">
 <button onClick={()=>setPage('home')} className="flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-600 text-white"><Home size={19}/></span><span className="text-xl font-extrabold tracking-tight">room<span className="text-brand-600">mate.</span></span></button>
 <nav className="hidden items-center gap-8 text-sm font-semibold text-slate-600 md:flex"><button onClick={()=>setPage('home')} className="hover:text-brand-600">Khám phá</button><button onClick={()=>setPage('how')} className="hover:text-brand-600">Cách hoạt động</button><button onClick={()=>setPage('safety')} className="hover:text-brand-600">An toàn</button></nav>
 <div className="flex items-center gap-2">{user?<><button onClick={()=>{setSelected(null);setMessages([]);setPage('inbox');loadConversations()}} className="relative flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"><MessageCircle size={17}/> <span className="hidden sm:inline">Tin nhắn</span>{unreadCount>0&&<span className="absolute -right-2 -top-2 grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-extrabold leading-none text-white ring-2 ring-white">{unreadCount>99?'99+':unreadCount}</span>}</button><button onClick={openProfile} className="hidden items-center gap-2 rounded-full border px-3 py-2 text-sm font-semibold sm:flex"><UserRound size={16}/>{user.name}</button><button onClick={openSettings} title="Cài đặt" aria-label="Cài đặt" className="rounded-xl p-2 text-slate-500 hover:bg-slate-100"><SettingsIcon size={18}/></button><button className="rounded-xl p-2 text-slate-500 hover:bg-slate-100" title="Đăng xuất" onClick={()=>{localStorage.removeItem('rm_token');setUser(null);setCryptoIdentity(null);setCryptoRecord(null);flash('Bạn đã đăng xuất.')}}><LogOut size={18}/></button></>:<button onClick={()=>setModal('login')} className="rounded-xl px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100">Đăng nhập</button>}<button onClick={()=>{if(!user)setModal('login');else setModal('listing')}} className="flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-brand-700"><Plus size={17}/> <span className="hidden sm:inline">Đăng tin</span></button></div>
 </div></header>
 <main className="mx-auto max-w-7xl px-5 pb-20">
 {page==='home'?<>
 <section className="relative mt-7 overflow-hidden rounded-[30px] bg-[#102d22] px-7 py-12 text-white md:px-14 md:py-16"><div className="absolute -right-20 -top-32 h-96 w-96 rounded-full bg-brand-500/20 blur-3xl"/><div className="relative max-w-2xl"><div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-emerald-100"><span className="h-2 w-2 rounded-full bg-emerald-400"/> Kết nối đúng người, tìm đúng nhà</div><h1 className="text-4xl font-black leading-[1.12] tracking-tight md:text-6xl">Ở cùng người hợp,<br/><span className="text-emerald-300">nhà thành tổ ấm.</span></h1><p className="mt-5 max-w-lg text-base leading-7 text-slate-300">Tìm bạn ở ghép phù hợp với ngân sách, khu vực và lối sống của bạn. Bắt đầu một trải nghiệm sống chung dễ chịu hơn.</p><div className="mt-8 flex flex-wrap gap-3"><a href="#listings" className="inline-flex items-center gap-2 rounded-xl bg-brand-500 px-5 py-3 font-bold text-white hover:bg-brand-600">Khám phá tin đăng <ArrowRight size={17}/></a><button onClick={()=>user?setModal('listing'):setModal('register')} className="rounded-xl border border-white/20 px-5 py-3 font-bold text-white hover:bg-white/10">Tôi muốn tìm bạn</button></div></div><div className="absolute bottom-0 right-8 hidden h-[90%] w-[37%] items-end justify-center md:flex"><div className="relative h-[82%] w-full max-w-sm rounded-t-[45%] border border-white/10 bg-gradient-to-br from-emerald-300/20 to-white/5 p-4"><div className="absolute inset-x-8 bottom-0 h-4/5 rounded-t-[48%] bg-gradient-to-b from-emerald-200/30 to-transparent"/><div className="absolute bottom-9 left-1/2 -translate-x-1/2 rounded-2xl border border-white/20 bg-white/10 p-4 text-center backdrop-blur"><div className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-full bg-emerald-200 text-brand-700"><Heart fill="currentColor"/></div><p className="text-sm font-bold">Tìm thấy người phù hợp</p><p className="mt-1 text-xs text-emerald-100">Cùng khu vực · Cùng ngân sách</p></div></div></div></section>

<section className="-mt-7 relative z-10 mx-auto max-w-5xl rounded-2xl border border-slate-200 bg-white p-3 shadow-xl shadow-slate-900/5 md:p-4">

  <div className="grid gap-3 md:grid-cols-[1.2fr_1fr_1fr_auto]">

    {/* Tìm kiếm từ khóa */}
    <label className="flex items-center gap-3 rounded-xl bg-slate-50 px-4 py-3">
      <Search className="shrink-0 text-brand-600" size={19}/>
      <input
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder="Tìm theo từ khóa..."
        className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
      />
    </label>

    {/* Tìm kiếm tỉnh/thành */}
    <div className="relative">
      <label className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-3">
        <MapPin size={18} className="shrink-0 text-brand-600"/>

        <input
          value={provinceSearch}
          onFocus={() => setProvinceDropdown(true)}
          onChange={e => {
            setProvinceSearch(e.target.value);
            setSelectedProvinceName('');
            setSelectedWardName('');
            setProvinceDropdown(true);
          }}
          placeholder="Tìm tỉnh/thành..."
          className="w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-slate-400"
        />

        {provinceSearch && (
          <button
            type="button"
            onClick={() => {
              setProvinceSearch('');
              setSelectedProvinceName('');
              setSelectedWardName('');
              setProvinceDropdown(false);
            }}
            className="text-slate-400 hover:text-slate-700"
            aria-label="Xóa tỉnh đã tìm"
          >
            <X size={16}/>
          </button>
        )}

        <ChevronDown size={16} className="shrink-0 text-slate-400"/>
      </label>

      {provinceDropdown && (
        <>
          <button
            type="button"
            aria-label="Đóng danh sách tỉnh"
            className="fixed inset-0 z-10 cursor-default"
            onClick={() => setProvinceDropdown(false)}
          />

          <div className="absolute left-0 right-0 top-full z-20 mt-2 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-xl">

            <button
              type="button"
              onClick={() => {
                setSelectedProvinceName('');
                setSelectedWardName('');
                setProvinceSearch('');
                setProvinceDropdown(false);
              }}
              className="w-full rounded-lg px-3 py-2.5 text-left text-sm text-slate-600 hover:bg-slate-50"
            >
              Tất cả tỉnh/thành
            </button>

            {filteredProvinces.length > 0 ? (
              filteredProvinces.map(p => (
                <button
                  type="button"
                  key={p.id}
                  onClick={() => {
                    setSelectedProvinceName(p.name_local);
                    setProvinceSearch(p.name_local);
                    setSelectedWardName('');
                    setProvinceDropdown(false);
                  }}
                  className={`w-full rounded-lg px-3 py-2.5 text-left text-sm hover:bg-emerald-50 ${
                    selectedProvinceName === p.name_local
                      ? 'bg-emerald-50 font-bold text-brand-700'
                      : 'text-slate-700'
                  }`}
                >
                  <span className="flex items-center justify-between">
                    {p.name_local}
                    {selectedProvinceName === p.name_local && (
                      <CheckCircle2 size={16} className="text-brand-600"/>
                    )}
                  </span>
                </button>
              ))
            ) : (
              <p className="px-3 py-4 text-center text-sm text-slate-400">
                Không tìm thấy tỉnh/thành phù hợp.
              </p>
            )}
          </div>
        </>
      )}
    </div>

    {/* Chọn xã/phường theo tỉnh */}
    <label className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-3">
      <MapPin size={17} className="shrink-0 text-brand-600"/>

      <select
        value={selectedWardName}
        onChange={e => setSelectedWardName(e.target.value)}
        disabled={!selectedProvinceName || searchWards.length === 0}
        className="w-full min-w-0 bg-transparent text-sm outline-none disabled:cursor-not-allowed disabled:text-slate-400"
      >
        <option value="">
          {selectedProvinceName
            ? 'Tất cả xã/phường'
            : 'Chọn tỉnh trước'}
        </option>

        {searchWards.map(w => (
          <option key={w.id} value={w.name_local}>
            {w.name_local}
          </option>
        ))}
      </select>
    </label>

    {/* Ngân sách */}
    <label className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-3">
      <SlidersHorizontal size={17} className="shrink-0 text-brand-600"/>

      <select
        value={budget}
        onChange={e => setBudget(e.target.value)}
        className="w-full bg-transparent text-sm outline-none"
      >
        <option value="all">Mọi mức giá</option>
        <option value="under2">Dưới 2 triệu</option>
        <option value="2to3">2–3 triệu</option>
        <option value="over3">Trên 3 triệu</option>
      </select>
    </label>

    {/* Nút tìm kiếm */}
    <button
      type="button"
      onClick={() => {
        setProvinceDropdown(false);
        document.getElementById('listings')?.scrollIntoView({
          behavior: 'smooth'
        });
      }}
      className="rounded-xl bg-brand-600 px-6 py-3 text-sm font-bold text-white hover:bg-brand-700"
    >
      Tìm kiếm
    </button>

  </div>

  {/* Hiển thị bộ lọc đang áp dụng */}
  {(selectedProvinceName || selectedWardName) && (
    <div className="mt-3 flex flex-wrap items-center gap-2 px-1 text-xs">
      <span className="text-slate-500">Đang lọc:</span>

      {selectedProvinceName && (
        <span className="rounded-full bg-emerald-50 px-3 py-1.5 font-semibold text-brand-700">
          {selectedProvinceName}
        </span>
      )}

      {selectedWardName && (
        <span className="rounded-full bg-emerald-50 px-3 py-1.5 font-semibold text-brand-700">
          {selectedWardName}
        </span>
      )}

      <button
        type="button"
        onClick={() => {
          setSelectedProvinceName('');
          setSelectedWardName('');
          setProvinceSearch('');
        }}
        className="font-semibold text-rose-600 hover:underline"
      >
        Xóa bộ lọc địa chỉ
      </button>
    </div>
  )}

</section>
 <section id="listings" className="pt-16"><div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-sm font-bold uppercase tracking-[.16em] text-brand-600">Cơ hội kết nối</p><h2 className="mt-2 text-3xl font-extrabold tracking-tight">Tin tìm bạn ở ghép</h2><p className="mt-2 text-sm text-slate-500">Khám phá những người đang tìm bạn đồng hành.</p></div><select value={gender} onChange={e=>setGender(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold outline-none focus:border-brand-500"><option>Tất cả</option><option>Nam</option><option>Nữ</option></select></div>
 <div className="mt-7 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{filtered.map((item,i)=><article key={item.id} className="group overflow-hidden rounded-2xl border border-slate-200 bg-white transition hover:-translate-y-1 hover:shadow-xl hover:shadow-slate-900/5"><div className={`relative h-48 overflow-hidden ${['bg-[#dcece4]','bg-[#e7e7df]','bg-[#e2e8f0]'][i%3]}`}><div className="absolute inset-0 grid place-items-center"><div className="flex h-28 w-40 items-center justify-center rounded-2xl border border-white/70 bg-white/30 shadow-inner"><Home size={48} strokeWidth={1} className="text-brand-700/50"/></div></div><span className="absolute left-4 top-4 rounded-full bg-white/90 px-3 py-1.5 text-xs font-bold text-slate-700">{item.gender_preference==='Không yêu cầu'?'Không giới hạn':`Ưu tiên ${item.gender_preference.toLowerCase()}`}</span><button onClick={()=>flash(user?'Đã lưu tin vào danh sách yêu thích (bản MVP).':'Đăng nhập để lưu tin yêu thích.')} className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full bg-white/90 text-slate-500 hover:text-rose-500"><Heart size={17}/></button></div><div className="p-5"><div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500"><MapPin size={14} className="text-brand-600"/>{item.district}, {item.city}</div><h3 className="mt-3 min-h-[52px] text-lg font-extrabold leading-6 group-hover:text-brand-700">{item.title}</h3><div className="mt-3 flex items-center justify-between"><p className="text-xl font-black text-brand-700">{money(item.price)}<span className="text-xs font-medium text-slate-400">/tháng</span></p><span className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-600">{item.room_type}</span></div><div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4"><div className="flex items-center gap-2"><div className="grid h-8 w-8 place-items-center rounded-full bg-emerald-50 text-xs font-bold text-brand-700">{(item.owner_name||'R').slice(0,1)}</div><span className="text-sm font-semibold text-slate-600">{item.owner_name||'Thành viên RoomMate'}</span></div><button onClick={()=>{setSelected(item);setModal('detail')}} className="flex items-center gap-1 text-sm font-bold text-brand-700">Chi tiết <ArrowRight size={15}/></button></div></div></article>)}</div>{filtered.length===0&&<div className="rounded-2xl border border-dashed border-slate-300 py-16 text-center"><Search className="mx-auto text-slate-300" size={32}/><p className="mt-3 font-bold">Chưa tìm thấy tin phù hợp</p><p className="mt-1 text-sm text-slate-500">Thử thay đổi từ khóa hoặc bộ lọc nhé.</p></div>}</section>
 <section className="mt-20 grid gap-5 rounded-3xl bg-[#eaf5ee] p-8 md:grid-cols-3 md:p-10"><div><div className="grid h-11 w-11 place-items-center rounded-xl bg-white text-brand-700"><Search/></div><h3 className="mt-4 text-lg font-extrabold">Tìm đúng nhu cầu</h3><p className="mt-2 text-sm leading-6 text-slate-600">Lọc theo khu vực, chi phí và mong muốn ở ghép.</p></div><div><div className="grid h-11 w-11 place-items-center rounded-xl bg-white text-brand-700"><UserRound/></div><h3 className="mt-4 text-lg font-extrabold">Hiểu nhau trước khi ở</h3><p className="mt-2 text-sm leading-6 text-slate-600">Tìm hiểu hồ sơ, thói quen và lối sống của người đăng.</p></div><div><div className="grid h-11 w-11 place-items-center rounded-xl bg-white text-brand-700"><ShieldCheck/></div><h3 className="mt-4 text-lg font-extrabold">Kết nối an tâm</h3><p className="mt-2 text-sm leading-6 text-slate-600">Chủ động trao đổi và xác minh thông tin trước khi gặp.</p></div></section>
 </>:page==='inbox'?<section className="mx-auto max-w-6xl py-8">
  <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
    <div>
      <p className="text-sm font-bold uppercase tracking-widest text-brand-600">Kết nối của bạn</p>
      <h1 className="mt-2 text-3xl font-black">Hộp thư</h1>
      <p className="mt-2 text-sm text-slate-500">Tất cả cuộc trò chuyện bạn gửi và nhận.</p>
    </div>
    <button onClick={loadConversations} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold hover:bg-slate-50">Làm mới</button>
  </div>

  <div className="grid min-h-[620px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm md:grid-cols-[320px_minmax(0,1fr)]">
    <aside className={`${selected?.user_id?'hidden md:block':'block'} border-r border-slate-200`}>
      <div className="border-b border-slate-200 px-4 py-4">
        <h2 className="font-extrabold">Cuộc trò chuyện</h2>
        <p className="mt-1 text-xs text-slate-500">{conversations.length} cuộc hội thoại</p>
      </div>
      <div className="max-h-[560px] overflow-y-auto">
        {inboxBusy?<p className="p-8 text-center text-sm text-slate-500">Đang tải hội thoại...</p>:
        conversations.length===0?<div className="p-8 text-center">
          <MessageCircle className="mx-auto text-slate-300" size={32}/>
          <p className="mt-3 text-sm font-bold">Chưa có hội thoại</p>
          <p className="mt-1 text-xs text-slate-500">Tin nhắn đến và đi sẽ xuất hiện tại đây.</p>
        </div>:conversations.map(c=><button key={c.other_user_id} onClick={()=>openConversation(c)} className={`flex w-full items-center gap-3 border-b border-slate-100 p-4 text-left hover:bg-slate-50 ${selected?.user_id===c.other_user_id?'bg-emerald-50':''}`}>
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-emerald-100 font-extrabold text-brand-700">{(c.other_name||'R').slice(0,1).toUpperCase()}</div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <p className="truncate font-extrabold text-slate-800">{c.other_name||'Thành viên RoomMate'}</p>
                {c.unread_count>0&&<span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-extrabold leading-none text-white">{c.unread_count>99?'99+':c.unread_count}</span>}
              </div>
              <span className="shrink-0 text-[10px] text-slate-400">{c.updated_at?new Date(c.updated_at).toLocaleDateString('vi-VN'):''}</span>
            </div>
            <p className="mt-1 truncate text-xs text-slate-500">{(c.last_sender_id===user.id?'Bạn: ':'')+(c.last_message||'Bắt đầu trò chuyện')}</p>
          </div>
        </button>)}
      </div>
    </aside>

    <main className={`${selected?.user_id?'flex':'hidden md:flex'} min-w-0 flex-col`}>
      {selected?.user_id?<>
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-4">
          <button onClick={()=>setSelected(null)} className="rounded-lg p-2 hover:bg-slate-100 md:hidden" aria-label="Quay lại danh sách">
            <ArrowRight className="rotate-180" size={18}/>
          </button>
          <div className="grid h-10 w-10 place-items-center rounded-full bg-emerald-100 font-extrabold text-brand-700">{(selected.owner_name||'R').slice(0,1).toUpperCase()}</div>
          <div>
            <h2 className="font-extrabold">{selected.owner_name||'Thành viên RoomMate'}</h2>
            <p className="text-xs text-slate-500">🔒 Mã hóa đầu cuối · khóa riêng trên thiết bị</p>
          </div>
        </div>
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto bg-slate-50/70 p-4">
          {messages.map((m,i)=><div key={m.id||i} className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm shadow-sm ${m.sender_id===user.id?'ml-auto bg-brand-600 text-white':'mr-auto border border-slate-200 bg-white text-slate-700'}`}>
            <p className="whitespace-pre-wrap break-words">{m.display_body||(m.is_e2ee?'🔒 Không thể giải mã tin nhắn':m.body)}</p>
            <p className={`mt-1 text-[10px] ${m.sender_id===user.id?'text-white/70':'text-slate-400'}`}>{m.created_at?new Date(m.created_at).toLocaleString('vi-VN'):''}</p>
          </div>)}
          {!messages.length&&<p className="m-auto text-sm text-slate-400">Chưa có tin nhắn. Hãy gửi lời chào để bắt đầu.</p>}
        </div>
        <form onSubmit={sendMessage} className="flex gap-2 border-t border-slate-200 bg-white p-3">
          <input value={messageText} onChange={e=>setMessageText(e.target.value)} className="input flex-1" placeholder="Nhập tin nhắn..."/>
          <button className="rounded-xl bg-brand-600 px-4 text-white" aria-label="Gửi tin nhắn"><Send size={18}/></button>
        </form>
      </>:<div className="hidden flex-1 items-center justify-center text-center text-slate-400 md:flex">
        <div><MessageCircle className="mx-auto" size={42}/><p className="mt-3 text-sm">Chọn một cuộc trò chuyện ở bên trái để xem tin nhắn.</p></div>
      </div>}
    </main>
  </div>
</section>:page==='settings'?<section className="mx-auto max-w-6xl py-8">
  <div className="mb-7 flex flex-wrap items-end justify-between gap-3">
   <div><p className="text-sm font-bold uppercase tracking-widest text-brand-600">Tùy chỉnh trải nghiệm</p><h1 className="mt-2 text-3xl font-black">Cài đặt</h1><p className="mt-2 text-sm text-slate-500">Quản lý tài khoản, quyền riêng tư và bảo mật RoomMate.</p></div>
   <button onClick={()=>setPage('home')} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold hover:bg-slate-50">Quay lại khám phá</button>
  </div>
  <div className="grid gap-5 md:grid-cols-[250px_minmax(0,1fr)]">
   <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
    {[['account',UserCog,'Tài khoản','Thông tin cá nhân'],['privacy',Eye,'Quyền riêng tư','Kiểm soát hồ sơ'],['security',LockKeyhole,'Bảo mật và mã hóa','E2EE và Recovery Key'],['notifications',Bell,'Thông báo','Tùy chọn trên thiết bị'],['appearance',Palette,'Giao diện','Trải nghiệm hiển thị'],['data',Database,'Dữ liệu','Thông tin và lưu trữ'],['help',CircleHelp,'Trợ giúp','Hỗ trợ RoomMate']].map(([id,Icon,label,desc])=><button key={id} onClick={()=>setSettingsTab(id)} className={`mb-1 flex w-full items-center gap-3 rounded-xl p-3 text-left transition ${settingsTab===id?'bg-emerald-50 text-brand-800':'text-slate-600 hover:bg-slate-50'}`}><Icon size={19}/><span className="min-w-0 flex-1"><span className="block text-sm font-bold">{label}</span><span className="block text-xs text-slate-400">{desc}</span></span><ChevronRight size={16}/></button>)}
   </aside>
   <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-7">
    {settingsTab==='account'&&<div><div className="mb-6"><h2 className="text-xl font-black">Thông tin tài khoản</h2><p className="mt-1 text-sm text-slate-500">Cập nhật thông tin hiển thị trên hồ sơ của bạn.</p></div><form onSubmit={saveProfile} className="grid gap-4 sm:grid-cols-2"><Field label="Họ và tên"><input value={profile.name||''} onChange={e=>setProfile({...profile,name:e.target.value})} className="input"/></Field><Field label="Số điện thoại"><input value={profile.phone||''} onChange={e=>setProfile({...profile,phone:e.target.value})} className="input"/></Field><Field label="Nghề nghiệp"><input value={profile.occupation||''} onChange={e=>setProfile({...profile,occupation:e.target.value})} className="input"/></Field><Field label="Giới tính"><input value={profile.gender||''} onChange={e=>setProfile({...profile,gender:e.target.value})} className="input"/></Field><Field label="Thói quen sinh hoạt" wide><input value={profile.habits||''} onChange={e=>setProfile({...profile,habits:e.target.value})} className="input"/></Field><Field label="Giới thiệu bản thân" wide><textarea rows="4" value={profile.bio||''} onChange={e=>setProfile({...profile,bio:e.target.value})} className="input"/></Field><div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4"><p className="text-xs text-slate-400">Email đăng nhập: {user?.email||'—'}</p><button className="rounded-xl bg-brand-600 px-5 py-3 text-sm font-bold text-white">Lưu thay đổi</button></div></form></div>}
    {settingsTab==='privacy'&&<div><h2 className="text-xl font-black">Quyền riêng tư</h2><p className="mt-1 text-sm text-slate-500">Một số tùy chọn được lưu trên trình duyệt hiện tại.</p><div className="mt-5 divide-y divide-slate-100">{[['profileVisibility','Hiển thị hồ sơ','Cho phép hồ sơ của bạn xuất hiện khi người khác tìm bạn ở ghép.']].map(([key,label,desc])=><div className="flex items-center justify-between gap-4 py-4" key={key}><div><p className="font-bold">{label}</p><p className="mt-1 text-sm text-slate-500">{desc}</p></div><input type="checkbox" checked={!!settingsPrefs[key]} onChange={e=>updateSetting(key,e.target.checked)} className="h-5 w-5 accent-emerald-700"/></div>)}</div><div className="mt-5 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-900">Lưu ý: tùy chọn hiển thị ở đây mới chỉ được lưu trên thiết bị, chưa được áp dụng bộ lọc ở máy chủ. Không nhập thông tin nhạy cảm vào phần giới thiệu công khai.</div><div className="mt-5 rounded-xl border border-slate-200 p-4"><p className="font-bold">Chặn người dùng</p><p className="mt-1 text-sm text-slate-500">Quản lý danh sách chặn chưa được hỗ trợ trong phiên bản hiện tại.</p></div></div>}
    {settingsTab==='security'&&<div><h2 className="text-xl font-black">Bảo mật và mã hóa</h2><p className="mt-1 text-sm text-slate-500">Thông tin bảo vệ tin nhắn riêng tư của bạn.</p><div className="mt-5 flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4"><LockKeyhole className="mt-0.5 text-emerald-700"/><div><p className="font-bold text-emerald-900">Mã hóa đầu cuối (E2EE)</p><p className="mt-1 text-sm leading-6 text-emerald-800">{cryptoIdentity?'Khóa riêng tư đã được mở khóa trong phiên hiện tại.':'Khóa riêng tư chưa được mở khóa trên thiết bị này.'} Nội dung tin nhắn được mã hóa trước khi gửi.</p></div></div><div className="mt-4 rounded-xl border border-slate-200 p-4"><div className="flex items-center justify-between gap-3"><div><p className="font-bold">Recovery Key</p><p className="mt-1 text-sm text-slate-500">{cryptoRecord?'Đã có bản sao lưu khóa riêng tư được mã hóa.':'Chưa tìm thấy bản sao lưu khóa.'}</p></div><ShieldCheck className="text-emerald-700"/></div><p className="mt-3 text-sm leading-6 text-slate-600">Recovery Key dùng để khôi phục khóa riêng tư trên thiết bị mới. RoomMate không thể xem hoặc tạo lại Recovery Key đã mất.</p>{cryptoRecord&&!cryptoIdentity&&<button onClick={()=>{setRecoveryInput('');setModal('e2ee_unlock')}} className="mt-4 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-bold text-white">Mở khóa bằng Recovery Key</button>}</div><div className="mt-4 rounded-xl bg-slate-50 p-4"><p className="font-bold">Thiết bị và phiên đăng nhập</p><p className="mt-1 text-sm leading-6 text-slate-500">Phiên bản hiện tại chưa có API liệt kê hoặc thu hồi thiết bị từ xa. Đăng xuất khỏi thiết bị dùng chung sau khi sử dụng.</p></div><p className="mt-4 text-xs leading-5 text-slate-400">Lưu ý: E2EE hiện tại là cơ chế mã hóa cơ bản của RoomMate, chưa có Forward Secrecy hoặc Double Ratchet như Signal.</p></div>}
    {settingsTab==='notifications'&&<div><h2 className="text-xl font-black">Thông báo</h2><p className="mt-1 text-sm text-slate-500">Tùy chỉnh lựa chọn thông báo được lưu trên trình duyệt này.</p><div className="mt-5 divide-y divide-slate-100">{[['messageNotifications','Thông báo tin nhắn','Cho phép bật lựa chọn nhận thông báo khi có tin nhắn mới.'],['marketingNotifications','Tin tức và cập nhật','Nhận thông tin về tính năng mới của RoomMate.']].map(([key,label,desc])=><div className="flex items-center justify-between gap-4 py-4" key={key}><div><p className="font-bold">{label}</p><p className="mt-1 text-sm text-slate-500">{desc}</p></div><input type="checkbox" checked={!!settingsPrefs[key]} onChange={e=>updateSetting(key,e.target.checked)} className="h-5 w-5 accent-emerald-700"/></div>)}</div><p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Đây mới là tùy chọn lưu cục bộ; thông báo đẩy của trình duyệt chưa được tích hợp.</p></div>}
    {settingsTab==='appearance'&&<div><h2 className="text-xl font-black">Giao diện</h2><p className="mt-1 text-sm text-slate-500">RoomMate hiện sử dụng giao diện sáng.</p><div className="mt-5 grid gap-3 sm:grid-cols-2"><div className="rounded-xl border-2 border-emerald-600 bg-[#f7f8f6] p-4"><Sun className="text-emerald-700"/><p className="mt-3 font-bold">Sáng</p><p className="text-xs text-slate-500">Giao diện hiện tại</p></div><div className="rounded-xl border border-slate-200 bg-slate-900 p-4 text-white opacity-60"><Moon/><p className="mt-3 font-bold">Tối</p><p className="text-xs text-slate-300">Chưa hỗ trợ</p></div></div></div>}
    {settingsTab==='data'&&<div><h2 className="text-xl font-black">Dữ liệu của bạn</h2><p className="mt-1 text-sm text-slate-500">Thông tin về dữ liệu được lưu trong RoomMate.</p><div className="mt-5 space-y-3"><div className="rounded-xl border border-slate-200 p-4"><p className="font-bold">Hồ sơ cá nhân</p><p className="mt-1 text-sm text-slate-500">Bạn có thể xem và chỉnh sửa thông tin trong mục Tài khoản.</p></div><div className="rounded-xl border border-slate-200 p-4"><p className="font-bold">Tin nhắn E2EE</p><p className="mt-1 text-sm text-slate-500">Tin nhắn mã hóa được lưu trên máy chủ dưới dạng ciphertext. Mất Recovery Key đồng nghĩa không thể giải mã bản sao lưu khóa để đọc lại tin nhắn cũ.</p></div><div className="rounded-xl border border-slate-200 p-4"><p className="font-bold">Xóa tài khoản và tải dữ liệu</p><p className="mt-1 text-sm text-slate-500">Các thao tác này chưa được cung cấp trong phiên bản hiện tại để tránh xóa nhầm hoặc tạo bản xuất dữ liệu không đầy đủ.</p></div></div></div>}
    {settingsTab==='help'&&<div><h2 className="text-xl font-black">Trợ giúp</h2><p className="mt-1 text-sm text-slate-500">Một vài lưu ý khi sử dụng RoomMate.</p><div className="mt-5 space-y-3"><div className="rounded-xl bg-slate-50 p-4"><p className="font-bold">An toàn khi tìm bạn ở ghép</p><p className="mt-1 text-sm leading-6 text-slate-600">Không chuyển tiền cọc trước khi xác minh người cho thuê và địa chỉ phòng. Nên gặp ở nơi công cộng và lập thỏa thuận rõ ràng.</p></div><div className="rounded-xl bg-slate-50 p-4"><p className="font-bold">Bảo vệ tài khoản</p><p className="mt-1 text-sm leading-6 text-slate-600">Không chia sẻ mật khẩu, OTP hoặc Recovery Key. Hãy lưu Recovery Key ở nơi an toàn, tách biệt với thiết bị đang dùng.</p></div><button onClick={()=>setPage('safety')} className="flex items-center gap-2 font-bold text-brand-700">Xem hướng dẫn an toàn <ArrowRight size={16}/></button></div></div>}
   </div>
  </div>
 </section>:<section className="mx-auto max-w-3xl py-20"><p className="font-bold uppercase tracking-widest text-brand-600">RoomMate</p><h1 className="mt-3 text-4xl font-black">{page==='how'?'Cách RoomMate hoạt động':'An toàn khi tìm bạn trọ'}</h1><p className="mt-5 leading-8 text-slate-600">{page==='how'?'Tạo tài khoản, hoàn thiện hồ sơ, tìm tin phù hợp và nhắn tin trực tiếp với người đăng. Khi đã thống nhất, hãy gặp nhau tại nơi công cộng và cùng kiểm tra điều kiện thuê trước khi đặt cọc.':'Không chuyển tiền đặt cọc khi chưa xác minh người cho thuê và nơi ở. Gặp mặt tại địa điểm an toàn, kiểm tra giấy tờ và thỏa thuận bằng văn bản. Không chia sẻ mật khẩu, mã OTP hoặc thông tin nhạy cảm.'}</p><button onClick={()=>setPage('home')} className="mt-8 rounded-xl bg-brand-600 px-5 py-3 font-bold text-white">Quay lại khám phá</button></section>}
 </main>
 <footer className="border-t border-slate-200 bg-white"><div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-8"><div><div className="text-lg font-extrabold">room<span className="text-brand-600">mate.</span></div><p className="mt-1 text-xs text-slate-500">Tìm người hợp, sẻ chia không gian sống.</p></div><p className="text-xs text-slate-400">© 2026 RoomMate. Sản phẩm MVP.</p></div></footer>
 {notice&&<div role="status" aria-live="polite" className="pointer-events-none fixed left-1/2 top-5 z-[100] flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white shadow-2xl ring-1 ring-white/10"><CheckCircle2 size={17} className="shrink-0 text-emerald-300"/><span>{notice}</span></div>}
 {modal&&<div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm" onMouseDown={e=>{if(e.target===e.currentTarget&&!['e2ee_setup','e2ee_unlock'].includes(modal))setModal('')}}><div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl md:p-8"><div className="mb-6 flex items-start justify-between"><div><p className="text-xs font-extrabold uppercase tracking-widest text-brand-600">RoomMate</p><h2 className="mt-1 text-2xl font-black">{modal==='e2ee_setup'?'Lưu Recovery Key':modal==='e2ee_unlock'?'Mở khóa tin nhắn':modal==='login'?'Chào mừng trở lại':modal==='register'?'Tạo tài khoản':modal==='listing'?'Đăng tin tìm bạn trọ':modal==='profile'?'Hồ sơ của tôi':modal==='chat'?'Trò chuyện':selected?.title||'Chi tiết tin đăng'}</h2></div>{modal!=='e2ee_setup'&&<button type="button" onClick={()=>{setRecoveryInput('');setModal('')}} className="rounded-full p-2 hover:bg-slate-100" aria-label="Đóng cửa sổ mở khóa"><X size={20}/></button>}</div>
 {modal==='e2ee_setup'&&<div className="space-y-4"><div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900"><strong>Hãy lưu Recovery Key ngay bây giờ.</strong> Đây là mã duy nhất giúp khôi phục khóa riêng để đọc tin nhắn E2EE trên thiết bị khác. RoomMate không lưu Recovery Key dạng có thể đọc được và không thể tạo lại nếu bạn làm mất mã.</div><div className="break-all rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-sm font-bold tracking-wide select-all">{recoveryKeyDisplay}</div><div className="grid gap-2 sm:grid-cols-2"><button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(recoveryKeyDisplay);flash('Đã sao chép Recovery Key.')}catch{flash('Không thể tự sao chép. Hãy chọn và sao chép mã thủ công.')}}} className="rounded-xl border border-slate-300 py-3 font-bold">Sao chép Recovery Key</button><button type="button" onClick={downloadRecoveryKey} className="rounded-xl border border-slate-300 py-3 font-bold">Tải Recovery Key (.txt)</button></div><label className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm leading-6 text-slate-700"><input type="checkbox" checked={recoveryKeyConfirmed} onChange={e=>setRecoveryKeyConfirmed(e.target.checked)} className="mt-1 h-4 w-4 accent-emerald-700"/><span>Tôi đã sao chép hoặc tải xuống Recovery Key và hiểu rằng nếu mất mã, tôi có thể mất quyền truy cập dữ liệu đã mã hóa.</span></label><button type="button" disabled={!recoveryKeyConfirmed} onClick={()=>{setRecoveryKeyDisplay('');setRecoveryKeyConfirmed(false);setModal('');flash('Thiết lập E2EE hoàn tất. Hãy giữ Recovery Key ở nơi an toàn.')}} className="w-full rounded-xl bg-brand-600 py-3 font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">Xác nhận và hoàn tất</button></div>}
 {modal==='e2ee_unlock'&&<form onSubmit={unlockCrypto} className="space-y-4"><p className="text-sm leading-6 text-slate-600">Nhập Recovery Key đã lưu khi thiết lập RoomMate lần đầu để giải mã khóa riêng trên thiết bị này.</p><Field label="Recovery Key"><textarea required rows="3" value={recoveryInput} onChange={e=>setRecoveryInput(e.target.value)} className="input font-mono" placeholder="Dán Recovery Key tại đây"/></Field><button disabled={cryptoBusy} className="w-full rounded-xl bg-brand-600 py-3 font-bold text-white disabled:opacity-50">{cryptoBusy?'Đang mở khóa...':'Mở khóa an toàn'}</button></form>}
 {['login','register'].includes(modal)&&<form onSubmit={submitAuth} className="space-y-4">{modal==='register'&&<Field label="Họ và tên"><input required value={authForm.name} onChange={e=>setAuthForm({...authForm,name:e.target.value})} placeholder="Tên hiển thị" className="input"/></Field>}<Field label="Email"><input required type="email" value={authForm.email} onChange={e=>setAuthForm({...authForm,email:e.target.value})} placeholder="you@example.com" className="input"/></Field><Field label="Mật khẩu"><input required minLength="8" type="password" value={authForm.password} onChange={e=>setAuthForm({...authForm,password:e.target.value})} placeholder="Ít nhất 8 ký tự" className="input"/></Field><button disabled={busy} className="w-full rounded-xl bg-brand-600 py-3 font-bold text-white disabled:opacity-50">{busy?'Đang xử lý...':modal==='login'?'Đăng nhập':'Tạo tài khoản'}</button><p className="text-center text-sm text-slate-500">{modal==='login'?'Chưa có tài khoản?':'Đã có tài khoản?'} <button type="button" onClick={()=>setModal(modal==='login'?'register':'login')} className="font-bold text-brand-700">{modal==='login'?'Đăng ký':'Đăng nhập'}</button></p></form>}
 {modal==='listing'&&<form onSubmit={submitListing} className="space-y-4">
  <Field label="Tiêu đề tin đăng"><input required maxLength="150" value={listing.title} onChange={e=>setListing({...listing,title:e.target.value})} placeholder="Ví dụ: Tìm bạn ở ghép gần trung tâm" className="input"/></Field>
  <Field label="Mô tả chi tiết"><textarea required rows="4" value={listing.description} onChange={e=>setListing({...listing,description:e.target.value})} placeholder="Mô tả phòng, chi phí, tiện ích và người bạn muốn tìm..." className="input"/></Field>
  <div className="grid gap-4 sm:grid-cols-2">
   <Field label="Tỉnh/thành phố"><select required value={listing.city} onChange={e=>setListing({...listing,city:e.target.value,district:''})} className="input"><option value="">-- Chọn tỉnh/thành --</option>{sortedProvinces.map(p=><option key={p.id} value={p.name_local}>{p.name_local}</option>)}</select></Field>
   <Field label="Phường/xã"><select required disabled={!listing.city} value={listing.district} onChange={e=>setListing({...listing,district:e.target.value})} className="input"><option value="">-- Chọn phường/xã --</option>{availableWards.map(w=><option key={w.id} value={w.name_local}>{w.name_local}</option>)}</select></Field>
   <Field label="Giá thuê mỗi tháng (VNĐ)"><input required type="number" min="0" value={listing.price} onChange={e=>setListing({...listing,price:e.target.value})} placeholder="Ví dụ: 2500000" className="input"/></Field>
   <Field label="Giới tính ưu tiên"><select value={listing.gender_preference} onChange={e=>setListing({...listing,gender_preference:e.target.value})} className="input"><option>Không yêu cầu</option><option>Nam</option><option>Nữ</option></select></Field>
   <Field label="Loại hình phòng"><select value={listing.room_type} onChange={e=>setListing({...listing,room_type:e.target.value})} className="input"><option>Ở ghép</option><option>Phòng riêng trong căn hộ</option><option>Căn hộ</option><option>Nhà nguyên căn</option></select></Field>
   <Field label="Thời gian có thể vào ở"><input value={listing.move_in} onChange={e=>setListing({...listing,move_in:e.target.value})} placeholder="Ví dụ: Có thể vào ngay" className="input"/></Field>
  </div>
  <button disabled={busy} className="w-full rounded-xl bg-brand-600 py-3 font-bold text-white disabled:opacity-50">{busy?'Đang đăng tin...':'Đăng tin ngay'}</button>
 </form>}
 {modal==='profile'&&<form onSubmit={saveProfile} className="space-y-4">{[['name','Họ và tên'],['phone','Số điện thoại'],['occupation','Nghề nghiệp'],['gender','Giới tính'],['habits','Thói quen sinh hoạt']].map(([k,l])=><Field key={k} label={l}><input value={profile[k]||''} onChange={e=>setProfile({...profile,[k]:e.target.value})} className="input"/></Field>)}<Field label="Giới thiệu bản thân"><textarea rows="3" value={profile.bio||''} onChange={e=>setProfile({...profile,bio:e.target.value})} className="input"/></Field><button className="w-full rounded-xl bg-brand-600 py-3 font-bold text-white">Lưu hồ sơ</button></form>}
 {modal==='detail'&&selected&&<div>
  <div className="mb-5 overflow-hidden rounded-2xl bg-slate-100">
   {(selected.image_url||selected.image||selected.photo_url)?<img src={selected.image_url||selected.image||selected.photo_url} alt={selected.title||'Ảnh bài đăng'} className="h-56 w-full object-cover"/>:<div className="flex h-56 flex-col items-center justify-center gap-2 text-slate-400"><Home size={52} strokeWidth={1.2}/><span className="text-sm">Bài đăng chưa có hình ảnh</span></div>}
  </div>
  <div className="flex items-center gap-2 text-sm text-slate-500"><MapPin size={16}/>{selected.district}, {selected.city}</div><p className="mt-4 text-2xl font-black text-brand-700">{money(selected.price)}<span className="text-sm font-medium text-slate-400">/tháng</span></p><p className="mt-4 leading-7 text-slate-600">{selected.description}</p><div className="mt-5 grid grid-cols-2 gap-3">{[['Giới tính',selected.gender_preference],['Loại hình',selected.room_type],['Thời gian vào ở',selected.move_in||'Thỏa thuận'],['Người đăng',selected.owner_name]].map(([a,b])=><div className="rounded-xl bg-slate-50 p-3" key={a}><p className="text-xs text-slate-400">{a}</p><p className="mt-1 text-sm font-bold">{b}</p></div>)}</div><button onClick={()=>openChat(selected)} className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-3 font-bold text-white"><MessageCircle size={18}/> Nhắn tin cho người đăng</button></div>}
 {modal==='chat'&&selected&&<div><p className="mb-4 text-sm text-slate-500">Trao đổi với {selected.owner_name}. Tin nhắn mới được mã hóa đầu cuối. Không gửi mã OTP hoặc thông tin tài chính nhạy cảm.</p><div className="mb-4 flex max-h-72 min-h-32 flex-col gap-2 overflow-y-auto rounded-xl bg-slate-50 p-3">{messages.map((m,i)=><div key={m.id||i} className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${m.sender_id===user.id?'ml-auto bg-brand-600 text-white':'bg-white text-slate-700'}`}>{m.display_body||(m.is_e2ee?'🔒 Không thể giải mã tin nhắn':m.body)}</div>)}{!messages.length&&<p className="m-auto text-sm text-slate-400">Hãy gửi lời chào để bắt đầu cuộc trò chuyện.</p>}</div><form onSubmit={sendMessage} className="flex gap-2"><input value={messageText} onChange={e=>setMessageText(e.target.value)} className="input" placeholder="Nhập tin nhắn..."/><button className="rounded-xl bg-brand-600 px-4 text-white"><Send size={18}/></button></form></div>}
 </div></div>}
 </div>
}
function Field({label,children,wide}){return <label className={`${wide?'sm:col-span-2':''} block`}><span className="mb-1.5 block text-sm font-bold text-slate-700">{label}</span>{children}</label>}
export default App;
