(() => {
  const SUPABASE_URL = "https://jrqovtgjtaqkbvlubovj.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_LnWaS84daAaqvU9Tm_qEtg_jenajh4I";
  const { createClient } = supabase;
  const db = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

  const $ = id => document.getElementById(id);
  const views = ["welcome","adminLogin","customerApp","adminApp"];
  let currentUser = null, currentRole = null, currentConversation = null;
  let realtimeChannel = null, refreshTimer = null;
  $("year").textContent = new Date().getFullYear();

  function show(view) {
    views.forEach(id => $(id).classList.toggle("hidden", id !== view));
    $("signoutBtn").classList.toggle("hidden", !["customerApp","adminApp"].includes(view));
  }
  function status(message) {
    const el = $("status"); el.textContent = message; el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 2800);
  }
  function safeText(value) { return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
  function timeLabel(value) {
    if (!value) return "";
    return new Date(value).toLocaleString([], {month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
  }
  function renderMessages(target, rows, ownId) {
    target.innerHTML = "";
    if (!rows.length) {
      target.innerHTML = '<div class="empty-state">No messages yet. Send Lumina a message to get started.</div>';
      return;
    }
    rows.forEach(m => {
      const bubble = document.createElement("div");
      bubble.className = "bubble" + (m.sender_id === ownId ? " mine" : "");
      bubble.innerHTML = safeText(m.content) + '<span class="time">' + safeText(timeLabel(m.created_at)) + '</span>';
      target.appendChild(bubble);
    });
    target.scrollTop = target.scrollHeight;
  }
  async function getProfile(userId) {
    const {data,error} = await db.from("profiles").select("id,customer_code,full_name,phone,role").eq("id",userId).single();
    if (error) throw error;
    return data;
  }
  function subscribe(table, callback) {
    if (realtimeChannel) db.removeChannel(realtimeChannel);
    realtimeChannel = db.channel("lumina-live-" + currentUser.id)
      .on("postgres_changes",{event:"*",schema:"public",table},callback)
      .subscribe();
  }

  $("customerBtn").addEventListener("click", async () => {
    $("customerBtn").disabled = true;
    try {
      const {data,error} = await db.auth.signInAnonymously();
      if (error) throw error;
      currentUser = data.user;
      currentRole = "customer";
      await loadCustomer();
    } catch (e) { status(e.message || "Unable to start customer session."); }
    finally { $("customerBtn").disabled = false; }
  });
  $("showAdminBtn").addEventListener("click", () => show("adminLogin"));
  $("backBtn").addEventListener("click", () => show("welcome"));
  $("adminForm").addEventListener("submit", async e => {
    e.preventDefault();
    $("loginError").textContent = "";
    try {
      const {data,error} = await db.auth.signInWithPassword({
        email:$("adminEmail").value.trim(), password:$("adminPassword").value
      });
      if (error) throw error;
      currentUser = data.user;
      const profile = await getProfile(currentUser.id);
      if (profile.role !== "admin") {
        await db.auth.signOut();
        throw new Error("This account does not have Admin permission.");
      }
      currentRole = "admin";
      await loadAdmin();
    } catch (e) { $("loginError").textContent = e.message || "Sign in failed."; }
  });
  $("signoutBtn").addEventListener("click", async () => {
    if (realtimeChannel) await db.removeChannel(realtimeChannel);
    realtimeChannel = null; currentUser = null; currentRole = null; currentConversation = null;
    await db.auth.signOut(); show("welcome");
  });

  async function loadCustomer() {
    show("customerApp");
    const profile = await getProfile(currentUser.id);
    $("customerCode").textContent = profile.customer_code || "Customer";
    const {data:conversation,error} = await db.from("conversations")
      .select("id").eq("customer_id",currentUser.id).single();
    if (error) throw error;
    currentConversation = conversation.id;
    await refreshCustomerMessages();
    subscribe("messages", payload => {
      if (payload.new?.conversation_id === currentConversation) refreshCustomerMessages();
    });
  }
  async function refreshCustomerMessages() {
    const {data,error} = await db.from("messages").select("id,conversation_id,sender_id,content,created_at")
      .eq("conversation_id",currentConversation).order("created_at",{ascending:true});
    if (error) throw error;
    renderMessages($("customerMessages"),data || [],currentUser.id);
  }
  $("customerSendForm").addEventListener("submit", async e => {
    e.preventDefault();
    const content = $("customerMessage").value.trim();
    if (!content || !currentConversation) return;
    $("customerMessage").value = "";
    const {error} = await db.from("messages").insert({
      conversation_id:currentConversation,sender_id:currentUser.id,content
    });
    if (error) { status(error.message); $("customerMessage").value = content; }
    else await refreshCustomerMessages();
  });

  async function loadAdmin() {
    show("adminApp");
    await refreshInbox();
    subscribe("messages", async () => {
      await refreshInbox();
      if (currentConversation) await refreshAdminMessages();
    });
  }
  async function refreshInbox() {
    const {data:conversations,error} = await db.from("conversations")
      .select("id,customer_id,last_message_at").order("last_message_at",{ascending:false,nullsFirst:false});
    if (error) throw error;
    const ids = (conversations || []).map(c => c.customer_id);
    let profiles = [];
    if (ids.length) {
      const result = await db.from("profiles").select("id,full_name,customer_code,phone").in("id",ids);
      if (result.error) throw result.error;
      profiles = result.data || [];
    }
    const profileMap = Object.fromEntries(profiles.map(p => [p.id,p]));
    const list = $("conversationList"); list.innerHTML = "";
    $("inboxCount").textContent = conversations.length;
    if (!conversations.length) {
      list.innerHTML = '<div class="empty-state">No customer conversations yet.</div>'; return;
    }
    for (const c of conversations) {
      const p = profileMap[c.customer_id] || {};
      const item = document.createElement("div");
      item.className = "conversation-item" + (currentConversation === c.id ? " active" : "");
      item.innerHTML = `<strong>${safeText(p.full_name || "New Customer")}</strong><small>${safeText(p.customer_code || "New account")} · ${safeText(p.phone || "Not verified")}</small>`;
      item.addEventListener("click", async () => {
        currentConversation = c.id;
        $("adminChatHeading").textContent = p.full_name || "Customer";
        $("adminSendForm").classList.remove("hidden");
        await refreshInbox(); await refreshAdminMessages();
      });
      list.appendChild(item);
    }
    if (currentConversation) {
      const active = conversations.find(c => c.id === currentConversation);
      if (!active) { currentConversation = null; $("adminSendForm").classList.add("hidden"); }
    }
  }
  async function refreshAdminMessages() {
    if (!currentConversation) return;
    const {data,error} = await db.from("messages").select("id,conversation_id,sender_id,content,created_at")
      .eq("conversation_id",currentConversation).order("created_at",{ascending:true});
    if (error) throw error;
    renderMessages($("adminMessages"),data || [],currentUser.id);
  }
  $("adminSendForm").addEventListener("submit", async e => {
    e.preventDefault();
    const content = $("adminMessage").value.trim();
    if (!content || !currentConversation) return;
    $("adminMessage").value = "";
    const {error} = await db.from("messages").insert({
      conversation_id:currentConversation,sender_id:currentUser.id,content
    });
    if (error) { status(error.message); $("adminMessage").value = content; }
    else await refreshAdminMessages();
  });

  // Restore a valid session on a returning device. Anonymous sessions persist locally.
  (async () => {
    try {
      const {data} = await db.auth.getSession();
      const session = data.session;
      if (!session) return;
      currentUser = session.user;
      const profile = await getProfile(currentUser.id);
      currentRole = profile.role;
      if (profile.role === "admin") await loadAdmin();
      else await loadCustomer();
    } catch (e) {
      console.warn("Session restore:",e);
      await db.auth.signOut();
      show("welcome");
    }
  })();

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js").catch(console.warn));
  }
})();
