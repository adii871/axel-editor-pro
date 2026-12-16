/* AXEL EDITOR PRO V3.0 — Supabase client application */
(() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const config = window.AXEL_CONFIG || {};
  const configured = config.SUPABASE_URL && config.SUPABASE_ANON_KEY &&
    !config.SUPABASE_URL.includes("YOUR_") && !config.SUPABASE_ANON_KEY.includes("YOUR_");
  let db, user, profile, currentView = "feed", selectedFile = null;
  const esc = (v="") => String(v).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const initials = (v="A") => esc(v.trim().slice(0,1).toUpperCase() || "A");
  const toast = (msg) => { const el=$("#toast"); el.textContent=msg; el.classList.add("show"); setTimeout(()=>el.classList.remove("show"),2800); };
  const show = (id) => { ["setup-screen","auth-screen","pending-screen","rejected-screen","app-screen"].forEach(x=>$("#"+x).classList.toggle("hidden",x!==id)); };
  const setMessage = (msg, error=false) => { $("#auth-message").textContent=msg; $("#auth-message").style.color=error?"#ff8799":"#64d9c5"; };
  const dateLabel = (d) => new Date(d).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"});
  const err = (e) => { console.error(e); toast(e?.message || "Something went wrong. Please try again."); };

  function switchAuth(tab) {
    $$("[data-auth-tab]").forEach(b=>b.classList.toggle("active",b.dataset.authTab===tab));
    $("#signin-form").classList.toggle("hidden",tab!=="signin");
    $("#signup-form").classList.toggle("hidden",tab!=="signup");
    setMessage("");
  }
  $$("[data-auth-tab]").forEach(b=>b.addEventListener("click",()=>switchAuth(b.dataset.authTab)));

  async function init() {
    $("#year").textContent = new Date().getFullYear();
    if (!configured || !window.supabase) { $("#connection-status").innerHTML="<i style='background:#ffbd61'></i> Setup required"; show("setup-screen"); return; }
    db = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY);
    $("#connection-status").innerHTML="<i></i> Connected";
    const {data:{session}} = await db.auth.getSession();
    if (session) await handleSession(session);
    else show("auth-screen");
    db.auth.onAuthStateChange((_event, session) => {
      setTimeout(async()=>{ if(session) await handleSession(session); else {user=null;profile=null;show("auth-screen");$("#signout-btn").classList.add("hidden");}},0);
    });
  }

  async function handleSession(session) {
    user = session.user;
    $("#signout-btn").classList.remove("hidden");
    const {data:p,error} = await db.from("profiles").select("*").eq("id",user.id).maybeSingle();
    if (error) { err(error); show("auth-screen"); return; }
    if (!p) { show("pending-screen"); return; }
    profile=p;
    if (p.status==="pending") { show("pending-screen"); return; }
    if (p.status!=="approved" && p.role!=="admin") { show("rejected-screen"); return; }
    $("#side-name").textContent=p.display_name;
    $("#side-handle").textContent="@"+p.username;
    $("#side-avatar").textContent=initials(p.display_name);
    $("#composer-avatar").textContent=initials(p.display_name);
    $("#admin-nav").classList.toggle("hidden",p.role!=="admin");
    $("#account-status").textContent=p.role==="admin"?"Administrator":"Approved member";
    show("app-screen");
    await loadFeed();
    if(p.role==="admin") await loadPendingCount();
  }

  $("#signin-form").addEventListener("submit",async e=>{
    e.preventDefault(); const f=new FormData(e.currentTarget);
    const {error}=await db.auth.signInWithPassword({email:f.get("email"),password:f.get("password")});
    if(error) setMessage(error.message,true); else setMessage("Signed in. Loading your space…");
  });
  $("#signup-form").addEventListener("submit",async e=>{
    e.preventDefault(); const f=new FormData(e.currentTarget);
    const username=String(f.get("username")).trim().toLowerCase();
    const {data,error}=await db.auth.signUp({
      email:f.get("email"),password:f.get("password"),
      options:{data:{display_name:String(f.get("display_name")).trim(),username}}
    });
    if(error){setMessage(error.message,true);return;}
    setMessage(data.session ? "Account created. Your request is waiting for admin approval." : "Check your email to confirm your account. After confirmation, your request will be reviewed.");
    if(data.session) await handleSession(data.session);
  });
  $("#reset-password").addEventListener("click",async()=>{
    const email=$("#signin-form [name=email]").value.trim();
    if(!email){setMessage("Enter your email first, then choose Forgot password.",true);return;}
    const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});
    setMessage(error?error.message:"Password reset email sent.",!!error);
  });
  async function signOut(){if(db) await db.auth.signOut();show("auth-screen");switchAuth("signin");}
  $("#signout-btn").addEventListener("click",signOut);
  $("#pending-signout").addEventListener("click",signOut);
  $("#rejected-signout").addEventListener("click",signOut);

  async function loadFeed() {
    $("#feed-list").innerHTML='<div class="loading">Loading community posts…</div>';
    const {data,error}=await db.from("posts").select("id,content,media_path,media_type,created_at,author:profiles!posts_user_id_fkey(id,display_name,username)").order("created_at",{ascending:false}).limit(40);
    if(error){$("#feed-list").innerHTML='<div class="empty">Could not load posts. Check your Supabase schema and RLS policies.</div>';return;}
    if(!data.length){$("#feed-list").innerHTML='<div class="empty">No posts yet. Be the first to share something you made ✦</div>';return;}
    const ids=data.map(p=>p.id);
    const [{data:likes},{data:comments}] = await Promise.all([
      db.from("likes").select("post_id,user_id").in("post_id",ids),
      db.from("comments").select("id,post_id,content,user_id,created_at,author:profiles!comments_user_id_fkey(display_name)").in("post_id",ids).order("created_at",{ascending:true})
    ]);
    const liked=new Set((likes||[]).filter(x=>x.user_id===user.id).map(x=>x.post_id));
    $("#feed-list").innerHTML=data.map(p=>postHTML(p,likes||[],comments||[],liked.has(p.id))).join("");
    wirePostActions();
  }
  function postHTML(p,likes,comments,liked) {
    const own=p.author?.id===user.id;
    const media=p.media_path ? `<div class="media-slot" data-media="${esc(p.media_path)}" data-type="${esc(p.media_type||"")}"></div>`:"";
    const cm=comments.filter(c=>c.post_id===p.id);
    return `<article class="panel post-card" data-post="${p.id}">
      <div class="post-head"><div class="mini-avatar">${initials(p.author?.display_name)}</div><div class="post-meta"><b>${esc(p.author?.display_name||"Creator")}</b><small>@${esc(p.author?.username||"creator")} · ${dateLabel(p.created_at)}</small></div>${own?'<span class="tiny muted">YOUR POST</span>':""}</div>
      <div class="post-content">${esc(p.content)}</div>${media}
      <div class="post-actions"><button class="action-btn ${liked?"liked":""}" data-like="${p.id}">${liked?"♥":"♡"} ${likes.filter(x=>x.post_id===p.id).length} Likes</button><button class="action-btn" data-focus-comment="${p.id}">▢ ${cm.length} Comments</button>${own?`<button class="action-btn" data-delete="${p.id}">Delete</button>`:""}</div>
      <div class="comment-list">${cm.map(c=>`<div class="comment"><b>${esc(c.author?.display_name||"Creator")}</b>${esc(c.content)}</div>`).join("")}</div>
      <form class="comment-box" data-comment="${p.id}"><input name="content" maxlength="500" placeholder="Write a thoughtful comment…" required><button class="btn btn-secondary" type="submit">Send</button></form>
    </article>`;
  }
  async function hydrateMedia() {
    const slots=$$(".media-slot");
    for(const slot of slots){
      const {data,error}=await db.storage.from("community-media").createSignedUrl(slot.dataset.media,3600);
      if(error) continue;
      const url=esc(data.signedUrl);
      slot.innerHTML=slot.dataset.type.startsWith("video")?`<video class="post-media" controls preload="metadata" src="${url}"></video>`:`<img class="post-media" loading="lazy" src="${url}" alt="Community post media">`;
    }
  }
  function wirePostActions(){
    $$("[data-like]").forEach(b=>b.addEventListener("click",async()=>{
      const post_id=b.dataset.like;
      const {data:existing}=await db.from("likes").select("post_id").eq("post_id",post_id).eq("user_id",user.id).maybeSingle();
      const result=existing?await db.from("likes").delete().eq("post_id",post_id).eq("user_id",user.id):await db.from("likes").insert({post_id,user_id:user.id});
      if(result.error) err(result.error); else await loadFeed();
    }));
    $$("[data-comment]").forEach(form=>form.addEventListener("submit",async e=>{
      e.preventDefault();const content=new FormData(form).get("content").trim();if(!content)return;
      const {error}=await db.from("comments").insert({post_id:form.dataset.comment,user_id:user.id,content});
      if(error)err(error);else await loadFeed();
    }));
    $$("[data-focus-comment]").forEach(b=>b.addEventListener("click",()=>b.closest(".post-card").querySelector(".comment-box input").focus()));
    $$("[data-delete]").forEach(b=>b.addEventListener("click",async()=>{
      if(!confirm("Delete this post?"))return;
      const {error}=await db.from("posts").delete().eq("id",b.dataset.delete);
      if(error)err(error);else{toast("Post deleted.");await loadFeed();}
    }));
    hydrateMedia();
  }

  $("#post-media").addEventListener("change",e=>{
    selectedFile=e.target.files[0]||null;$("#file-name").textContent=selectedFile?selectedFile.name:"Images or short videos · 20 MB max";
  });
  $("#post-form").addEventListener("submit",async e=>{
    e.preventDefault();const content=new FormData(e.currentTarget).get("content").trim();
    if(!content&&!selectedFile){toast("Add some text or media first.");return;}
    const btn=e.currentTarget.querySelector("button[type=submit]");btn.disabled=true;btn.textContent="Publishing…";
    try{
      let media_path=null,media_type=null;
      if(selectedFile){
        if(selectedFile.size>20*1024*1024)throw new Error("Media must be 20 MB or smaller.");
        if(!selectedFile.type.startsWith("image/")&&!["video/mp4","video/webm"].includes(selectedFile.type))throw new Error("Use an image, MP4 or WebM video.");
        const safeName=selectedFile.name.replace(/[^a-zA-Z0-9._-]/g,"_");
        media_path=`${user.id}/${crypto.randomUUID()}-${safeName}`;
        const {error:upErr}=await db.storage.from("community-media").upload(media_path,selectedFile,{upsert:false,contentType:selectedFile.type});
        if(upErr)throw upErr; media_type=selectedFile.type;
      }
      const {error}=await db.from("posts").insert({user_id:user.id,content,media_path,media_type});
      if(error){if(media_path)await db.storage.from("community-media").remove([media_path]);throw error;}
      e.currentTarget.reset();selectedFile=null;$("#file-name").textContent="Images or short videos · 20 MB max";toast("Your post is live ✦");await loadFeed();
    }catch(ex){err(ex);}finally{btn.disabled=false;btn.innerHTML="Publish post ↗";}
  });
  $("#refresh-feed").addEventListener("click",loadFeed);

  async function loadCreators(query=""){
    $("#creator-list").innerHTML='<div class="loading">Finding creators…</div>';
    let req=db.from("profiles").select("id,display_name,username").eq("status","approved").neq("id",user.id).order("display_name").limit(50);
    if(query)req=req.or(`display_name.ilike.%${query}%,username.ilike.%${query}%`);
    const {data,error}=await req;if(error){err(error);return;}
    const {data:follows}=await db.from("follows").select("following_id").eq("follower_id",user.id);
    const followed=new Set((follows||[]).map(x=>x.following_id));
    $("#creator-list").innerHTML=data.length?data.map(p=>`<div class="panel creator-card"><div class="mini-avatar">${initials(p.display_name)}</div><div class="creator-info"><b>${esc(p.display_name)}</b><small>@${esc(p.username)}</small></div><button class="btn ${followed.has(p.id)?"btn-secondary":"btn-primary"}" data-follow="${p.id}">${followed.has(p.id)?"Following":"Follow"}</button></div>`).join(""):'<div class="empty">No creators found.</div>';
    $$("[data-follow]").forEach(b=>b.addEventListener("click",async()=>{
      const following_id=b.dataset.follow;
      const existing=followed.has(following_id);
      const result=existing?await db.from("follows").delete().eq("follower_id",user.id).eq("following_id",following_id):await db.from("follows").insert({follower_id:user.id,following_id});
      if(result.error)err(result.error);else loadCreators($("#creator-search").value.trim());
    }));
  }
  let searchTimer;$("#creator-search").addEventListener("input",e=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>loadCreators(e.target.value.trim()),250);});

  async function loadProfile(){
    const [{count:posts},{count:followers},{count:following}] = await Promise.all([
      db.from("posts").select("*",{count:"exact",head:true}).eq("user_id",user.id),
      db.from("follows").select("*",{count:"exact",head:true}).eq("following_id",user.id),
      db.from("follows").select("*",{count:"exact",head:true}).eq("follower_id",user.id)
    ]);
    $("#profile-card").innerHTML=`<div class="profile-avatar">${initials(profile.display_name)}</div><div><div class="eyebrow">CREATOR PROFILE</div><h3>${esc(profile.display_name)}</h3><p class="muted">@${esc(profile.username)}</p><div class="profile-stats"><span><b>${posts||0}</b> posts</span><span><b>${followers||0}</b> followers</span><span><b>${following||0}</b> following</span></div></div>`;
    const {data,error}=await db.from("posts").select("id,content,media_path,media_type,created_at,author:profiles!posts_user_id_fkey(id,display_name,username)").eq("user_id",user.id).order("created_at",{ascending:false});
    $("#profile-posts").innerHTML=error?'<div class="empty">Could not load your posts.</div>':data.length?data.map(p=>postHTML(p,[],[],false)).join(""):'<div class="empty">Your posts will appear here.</div>';
    wirePostActions();
  }
  async function loadPendingCount(){
    const {count}=await db.from("profiles").select("*",{count:"exact",head:true}).eq("status","pending");
    $("#pending-count").textContent=count||0;
  }
  async function loadAdmin(){
    $("#admin-list").innerHTML='<div class="loading">Loading requests…</div>';
    const {data,error}=await db.from("profiles").select("id,display_name,username,created_at").eq("status","pending").order("created_at",{ascending:true});
    if(error){err(error);return;}
    $("#admin-list").innerHTML=data.length?data.map(p=>`<div class="panel admin-row"><div class="mini-avatar">${initials(p.display_name)}</div><div class="grow"><b>${esc(p.display_name)}</b><small>@${esc(p.username)} · Requested ${dateLabel(p.created_at)}</small></div><div class="admin-actions"><button class="btn btn-primary" data-approve="${p.id}">Approve</button><button class="btn btn-secondary" data-reject="${p.id}">Reject</button></div></div>`).join(""):'<div class="empty">No pending membership requests.</div>';
    $$("[data-approve]").forEach(b=>b.addEventListener("click",()=>reviewMember(b.dataset.approve,"approved")));
    $$("[data-reject]").forEach(b=>b.addEventListener("click",()=>reviewMember(b.dataset.reject,"rejected")));
  }
  async function reviewMember(id,status){
    const {error}=await db.from("profiles").update({status}).eq("id",id);
    if(error)err(error);else{toast(status==="approved"?"Member approved.":"Request rejected.");await loadAdmin();await loadPendingCount();}
  }
  async function navigate(view){
    currentView=view;
    $$(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view===view));
    $$(".view").forEach(v=>v.classList.add("hidden"));
    $("#"+view+"-view").classList.remove("hidden");
    const titles={feed:["YOUR CREATIVE SPACE","Community feed"],discover:["MEET THE COMMUNITY","Discover creators"],profile:["YOUR CREATOR IDENTITY","My profile"],admin:["COMMUNITY CONTROL","Admin review"]};
    $("#page-kicker").textContent=titles[view][0];$("#page-title").innerHTML=esc(titles[view][1])+"<span>.</span>";
    if(view==="discover")await loadCreators();if(view==="profile")await loadProfile();if(view==="admin")await loadAdmin();
  }
  $$(".nav-item").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.view)));
  init().catch(err);
})();