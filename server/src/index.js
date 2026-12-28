import 'dotenv/config';
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import db from './db.js';
import { auth } from './middleware.js';

const app=express(), PORT=process.env.PORT||4000;
const httpServer=createServer(app);
const SECRET=process.env.JWT_SECRET;
if(!SECRET || SECRET.length<32) throw new Error('JWT_SECRET must contain at least 32 characters.');

const allowedOrigins=(process.env.CLIENT_ORIGIN||'http://localhost:5173').split(',').map(s=>s.trim());
const io=new Server(httpServer,{
 cors:{origin:allowedOrigins,methods:['GET','POST']}
});

// Xác thực kết nối realtime bằng JWT mà RoomMate đang sử dụng.
io.use((socket,next)=>{
 try{
  const userToken=socket.handshake.auth?.token;
  if(!userToken)return next(new Error('Chưa đăng nhập'));
  const decoded=jwt.verify(userToken,SECRET);
  socket.data.userId=decoded.id;
  next();
 }catch{next(new Error('Token không hợp lệ'));}
});

// Mỗi người dùng chỉ tham gia phòng riêng của chính họ.
io.on('connection',socket=>{
 socket.join(`user:${socket.data.userId}`);
});
app.use(helmet());
app.use(cors({origin:(process.env.CLIENT_ORIGIN||'http://localhost:5173').split(',').map(s=>s.trim())}));
app.use(express.json({limit:'1mb'})); app.use(morgan('dev'));

const fail=(res,error,status=500)=>res.status(status).json({error});
const publicUser=u=>({id:u.id,name:u.name,email:u.email});
const tokenFor=u=>jwt.sign({id:u.id,email:u.email},SECRET,{expiresIn:'7d'});
const getUser=async id=>db.from('users').select('*').eq('id',id).maybeSingle();

app.get('/api/health', async (_, res) => {
  console.log('HEALTH ROUTE VERSION: DEBUG-2026');

  try {
    console.log('URL EXISTS:', !!process.env.SUPABASE_URL);
    console.log('KEY EXISTS:', !!process.env.SUPABASE_SERVICE_ROLE_KEY);

    const result = await db
      .from('users')
      .select('id')
      .limit(1);

    console.log('SUPABASE RESULT:', result);

    return res.status(result.error ? 503 : 200).json({
      ok: !result.error,
      error: result.error?.message || null,
      code: result.error?.code || null,
      details: result.error?.details || null
    });

  } catch (err) {
    console.error('DEBUG ERROR:', err);

    return res.status(503).json({
      ok: false,
      error: err?.message || String(err),
      type: typeof err
    });
  }
});

app.post('/api/auth/register',async(req,res)=>{
 const {name,email,password}=req.body||{};
 if(!name?.trim()||!email?.trim()||!password||password.length<8)return fail(res,'Nhập tên, email và mật khẩu ít nhất 8 ký tự.',400);
 const normalized=email.trim().toLowerCase();
 const {data:existing,error:lookupError}=await db.from('users').select('id').eq('email',normalized).maybeSingle();
 if(lookupError)return fail(res,'Không thể kiểm tra tài khoản.');
 if(existing)return fail(res,'Email này đã được sử dụng.',409);
 const {data:user,error}=await db.from('users').insert({name:name.trim(),email:normalized,password_hash:await bcrypt.hash(password,12)}).select().single();
 if(error)return fail(res,'Không thể tạo tài khoản.');
 const {error:profileError}=await db.from('profiles').insert({user_id:user.id});
 if(profileError){await db.from('users').delete().eq('id',user.id);return fail(res,'Không thể tạo hồ sơ tài khoản.');}
 res.status(201).json({token:tokenFor(user),user:publicUser(user)});
});
app.post('/api/auth/login',async(req,res)=>{
 const {email,password}=req.body||{};
 const {data:user,error}=await db.from('users').select('*').eq('email',(email||'').trim().toLowerCase()).maybeSingle();
 if(error)return fail(res,'Không thể đăng nhập.');
 if(!user||!await bcrypt.compare(password||'',user.password_hash))return fail(res,'Email hoặc mật khẩu chưa chính xác.',401);
 res.json({token:tokenFor(user),user:publicUser(user)});
});
app.get('/api/auth/me',auth,async(req,res)=>{
 const {data:user,error}=await getUser(req.user.id);
 if(error)return fail(res,'Không thể tải tài khoản.');
 if(!user)return fail(res,'Không tìm thấy tài khoản.',404);
 res.json({user:publicUser(user)});
});

app.get('/api/listings',async(req,res)=>{
 const {q='',city='',district='',gender='',minPrice='',maxPrice='',page='1'}=req.query;
 let query=db.from('listings').select('*,users!listings_user_id_fkey(name)',{count:'exact'});
 if(q)query=query.or(`title.ilike.%${q}%,description.ilike.%${q}%`);
 if(city)query=query.eq('city',city);
 if(district)query=query.ilike('district',`%${district}%`);
 if(gender&&gender!=='Tất cả')query=query.or(`gender_preference.eq.${gender},gender_preference.eq.Không yêu cầu`);
 if(minPrice!=='')query=query.gte('price',Number(minPrice));
 if(maxPrice!=='')query=query.lte('price',Number(maxPrice));
 const p=Math.max(1,Number(page)||1),limit=12;
 const {data,error,count}=await query.order('created_at',{ascending:false}).range((p-1)*limit,p*limit-1);
 if(error)return fail(res,'Không thể tải danh sách tin đăng.');
 const items=(data||[]).map(({users,...l})=>({...l,owner_name:users?.name||'Thành viên RoomMate'}));
 res.json({items,total:count||0,page:p,pages:Math.ceil((count||0)/limit)});
});
app.get('/api/listings/:id',async(req,res)=>{
 const {data,error}=await db.from('listings').select('*,users!listings_user_id_fkey(name)').eq('id',req.params.id).maybeSingle();
 if(error)return fail(res,'Không thể tải tin đăng.');
 if(!data)return fail(res,'Tin đăng không tồn tại.',404);
 const {users,...item}=data;res.json({item:{...item,owner_name:users?.name}});
});
app.post('/api/listings',auth,async(req,res)=>{
 const b=req.body||{};
 if(!b.title?.trim()||!b.description?.trim()||!b.city?.trim()||!b.district?.trim()||!Number.isFinite(Number(b.price))||Number(b.price)<=0)return fail(res,'Vui lòng nhập đủ thông tin hợp lệ.',400);
 const payload={user_id:req.user.id,title:b.title.trim(),description:b.description.trim(),city:b.city.trim(),district:b.district.trim(),price:Number(b.price),gender_preference:b.gender_preference||'Không yêu cầu',move_in:b.move_in||'',room_type:b.room_type||'Ở ghép'};
 const {data,error}=await db.from('listings').insert(payload).select().single();
 if(error)return fail(res,'Không thể đăng tin.');
 res.status(201).json({item:data});
});
app.patch('/api/listings/:id',auth,async(req,res)=>{
 const {data:item,error}=await db.from('listings').select('*').eq('id',req.params.id).maybeSingle();
 if(error)return fail(res,'Không thể tải tin đăng.');
 if(!item)return fail(res,'Không tìm thấy tin đăng.',404);
 if(item.user_id!==req.user.id)return fail(res,'Bạn không có quyền sửa tin này.',403);
 const fields=['title','description','city','district','price','gender_preference','move_in','room_type'],updates={};
 for(const k of fields)if(req.body[k]!==undefined)updates[k]=req.body[k];
 if(!Object.keys(updates).length)return res.json({item});
 const {data,error:updateError}=await db.from('listings').update(updates).eq('id',item.id).select().single();
 if(updateError)return fail(res,'Không thể cập nhật tin đăng.');
 res.json({item:data});
});
app.delete('/api/listings/:id',auth,async(req,res)=>{
 const {data:item,error}=await db.from('listings').select('id,user_id').eq('id',req.params.id).maybeSingle();
 if(error)return fail(res,'Không thể tải tin đăng.');
 if(!item)return fail(res,'Không tìm thấy tin đăng.',404);
 if(item.user_id!==req.user.id)return fail(res,'Bạn không có quyền xóa tin này.',403);
 const {error:deleteError}=await db.from('listings').delete().eq('id',item.id);
 if(deleteError)return fail(res,'Không thể xóa tin đăng.');
 res.json({ok:true});
});

app.get('/api/profile/me',auth,async(req,res)=>{
 const [{data:user,error:userError},{data:profile,error:profileError}]=await Promise.all([
  db.from('users').select('name,email').eq('id',req.user.id).single(),
  db.from('profiles').select('*').eq('user_id',req.user.id).maybeSingle()
 ]);
 if(userError||profileError)return fail(res,'Không thể tải hồ sơ.');
 res.json({profile:{...user,...(profile||{})}});
});
app.put('/api/profile/me',auth,async(req,res)=>{
 const {name,phone,gender,occupation,bio,habits}=req.body||{};
 if(name?.trim()){const {error}=await db.from('users').update({name:name.trim()}).eq('id',req.user.id);if(error)return fail(res,'Không thể cập nhật tên.');}
 const {error}=await db.from('profiles').upsert({user_id:req.user.id,phone:phone||'',gender:gender||'',occupation:occupation||'',bio:bio||'',habits:habits||''},{onConflict:'user_id'});
 if(error)return fail(res,'Không thể lưu hồ sơ.');
 res.json({ok:true});
});

// E2EE: máy chủ chỉ lưu khóa công khai và bản khóa riêng đã được mã hóa bằng Recovery Key.
app.get('/api/crypto/keys/me',auth,async(req,res)=>{
 const {data,error}=await db.from('user_crypto_keys').select('*').eq('user_id',req.user.id).maybeSingle();
 if(error)return fail(res,'Không thể tải thông tin khóa mã hóa.');
 res.json({keys:data||null});
});
app.get('/api/crypto/keys/:userId',auth,async(req,res)=>{
 const {data,error}=await db.from('user_crypto_keys').select('user_id,box_public_key,sign_public_key,key_version').eq('user_id',req.params.userId).maybeSingle();
 if(error)return fail(res,'Không thể tải khóa công khai.');
 if(!data)return fail(res,'Người dùng chưa thiết lập mã hóa đầu cuối.',404);
 res.json({keys:data});
});
app.post('/api/crypto/keys',auth,async(req,res)=>{
 const b=req.body||{};
 const fields=['box_public_key','sign_public_key','encrypted_private_bundle','recovery_salt','recovery_nonce'];
 if(fields.some(k=>typeof b[k]!=='string'||!b[k].length)||b.key_version!==1)return fail(res,'Thông tin khóa mã hóa không hợp lệ.',400);
 const {data:existing,error:lookupError}=await db.from('user_crypto_keys').select('user_id').eq('user_id',req.user.id).maybeSingle();
 if(lookupError)return fail(res,'Không thể kiểm tra khóa mã hóa.');
 if(existing)return fail(res,'Tài khoản đã có bộ khóa mã hóa. Không thể ghi đè khóa hiện tại.',409);
 const {error}=await db.from('user_crypto_keys').insert({user_id:req.user.id,...Object.fromEntries(fields.map(k=>[k,b[k]])),key_version:1});
 if(error)return fail(res,'Không thể lưu khóa mã hóa.');
 res.status(201).json({ok:true});
});

app.get('/api/conversations',auth,async(req,res)=>{
 const currentUserId=req.user.id;
 const {data:rows,error}=await db.from('messages')
  .select('id,sender_id,receiver_id,body,is_e2ee,created_at')
  .or(`sender_id.eq.${currentUserId},receiver_id.eq.${currentUserId}`)
  .order('created_at',{ascending:false});
 if(error)return fail(res,'Không thể tải hộp thư đến.');
 const latestByUser=new Map();
 for(const m of (rows||[])){
  const otherId=m.sender_id===currentUserId?m.receiver_id:m.sender_id;
  if(!latestByUser.has(otherId))latestByUser.set(otherId,m);
 }
 const otherIds=[...latestByUser.keys()];
 if(!otherIds.length)return res.json({conversations:[]});
 const [{data:people,error:peopleError},{data:unreadRows,error:unreadError}]=await Promise.all([
  db.from('users').select('id,name').in('id',otherIds),
  db.from('messages').select('sender_id').eq('receiver_id',currentUserId).eq('is_read',false).in('sender_id',otherIds)
 ]);
 if(peopleError)return fail(res,'Không thể tải thông tin người trò chuyện.');
 if(unreadError)return fail(res,'Không thể tải số tin nhắn chưa đọc.');
 const nameById=new Map((people||[]).map(p=>[p.id,p.name]));
 const unreadByUser=new Map();
 for(const m of (unreadRows||[]))unreadByUser.set(m.sender_id,(unreadByUser.get(m.sender_id)||0)+1);
 const conversations=otherIds.map(otherId=>{
  const m=latestByUser.get(otherId);
  return {other_user_id:otherId,other_name:nameById.get(otherId)||'Thành viên RoomMate',last_message:m.is_e2ee?'🔒 Tin nhắn được mã hóa':m.body,last_sender_id:m.sender_id,updated_at:m.created_at,unread_count:unreadByUser.get(otherId)||0};
 }).sort((a,b)=>new Date(b.updated_at)-new Date(a.updated_at));
 res.json({conversations});
});
app.get('/api/unread-count',auth,async(req,res)=>{
 const {count,error}=await db.from('messages').select('id',{count:'exact',head:true}).eq('receiver_id',req.user.id).eq('is_read',false);
 if(error)return fail(res,'Không thể tải số tin nhắn chưa đọc.');
 res.json({count:count||0});
});
app.get('/api/messages/:userId',auth,async(req,res)=>{
 const other=req.params.userId;
 const {error:readError}=await db.from('messages').update({is_read:true}).eq('sender_id',other).eq('receiver_id',req.user.id).eq('is_read',false);
 if(readError)return fail(res,'Không thể cập nhật trạng thái đã đọc.');
 const {data,error}=await db.from('messages').select('*').or(`and(sender_id.eq.${req.user.id},receiver_id.eq.${other}),and(sender_id.eq.${other},receiver_id.eq.${req.user.id})`).order('created_at',{ascending:true});
 if(error)return fail(res,'Không thể tải tin nhắn.');
 res.json({messages:data||[]});
});
app.post('/api/messages',auth,async(req,res)=>{
 const {receiver_id,body,is_e2ee}=req.body||{};
 if(!receiver_id||typeof body!=='string'||!body.trim()||body.length>20000||is_e2ee!==true)return fail(res,'Tin nhắn phải được mã hóa đầu cuối trước khi gửi.',400);
 if(receiver_id===req.user.id)return fail(res,'Bạn không thể nhắn tin cho chính mình.',400);
 const {data:receiver,error:lookupError}=await getUser(receiver_id);
 if(lookupError)return fail(res,'Không thể kiểm tra người nhận.');
 if(!receiver)return fail(res,'Người nhận không tồn tại.',404);
 const {data:receiverKeys,error:keyError}=await db.from('user_crypto_keys').select('user_id').eq('user_id',receiver_id).maybeSingle();
 if(keyError)return fail(res,'Không thể kiểm tra khóa người nhận.');
 if(!receiverKeys)return fail(res,'Người nhận chưa thiết lập mã hóa đầu cuối.',409);
 const {data:message,error}=await db.from('messages').insert({sender_id:req.user.id,receiver_id,body:body.trim(),is_e2ee:true}).select().single();
 if(error)return fail(res,'Không thể gửi tin nhắn.');
 const {data:sender}=await db.from('users').select('id,name').eq('id',req.user.id).maybeSingle();
 io.to(`user:${receiver_id}`).emit('new_message',{message,sender_name:sender?.name||'Thành viên RoomMate'});
 res.status(201).json({message});
});
app.use((err,req,res,next)=>{console.error(err);res.status(500).json({error:'Đã xảy ra lỗi máy chủ.'});});
httpServer.listen(PORT,()=>console.log(`RoomMate API running at http://localhost:${PORT}`));
