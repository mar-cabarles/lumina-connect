
(() => {
  "use strict";

  // --------------------------------------------------
  // SUPABASE CONFIGURATION
  // --------------------------------------------------

  const SUPABASE_URL = "https://jrqovtgjtaqkbvlubovj.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY =
    "sb_publishable_LnWaS84daAaqvU9Tm_qEtg_jenajh4I";

  const { createClient } = supabase;
  const db = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

  // --------------------------------------------------
  // ELEMENTS AND APPLICATION STATE
  // --------------------------------------------------

  const $ = id => document.getElementById(id);

  const views = [
    "welcome",
    "customerAccess",
    "adminLogin",
    "customerApp",
    "adminApp"
  ];

  let currentUser = null;
  let currentRole = null;
  let currentConversation = null;
  let realtimeChannel = null;
  let selectedMethod = null;

  $("year").textContent = new Date().getFullYear();

  // --------------------------------------------------
  // GENERAL HELPERS
  // --------------------------------------------------

  function show(view) {
    views.forEach(id => {
      $(id).classList.toggle("hidden", id !== view);
    });

    $("signoutBtn").classList.toggle(
      "hidden",
      !["customerApp", "adminApp"].includes(view)
    );
  }

  function status(message) {
    const el = $("status");
    el.textContent = message;
    el.classList.add("show");

    setTimeout(() => el.classList.remove("show"), 3500);
  }

  function safeText(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[c]));
  }

  function timeLabel(value) {
    if (!value) return "";

    return new Date(value).toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit"
    });
  }

  function renderMessages(target, rows, ownId) {
    target.innerHTML = "";

    if (!rows.length) {
      target.innerHTML =
        '<div class="empty-state">No messages yet. Send eZBai a message to get started.</div>';
      return;
    }

    rows.forEach(message => {
      const bubble = document.createElement("div");

      bubble.className =
        "bubble" + (message.sender_id === ownId ? " mine" : "");

      bubble.innerHTML =
        safeText(message.content) +
        '<span class="time">' +
        safeText(timeLabel(message.created_at)) +
        "</span>";

      target.appendChild(bubble);
    });

    target.scrollTop = target.scrollHeight;
  }

  // --------------------------------------------------
  // PROFILE AND REALTIME
  // --------------------------------------------------

  async function getProfile(userId) {
    const { data, error } = await db
      .from("profiles")
      .select(
        "id,customer_code,full_name,phone,messenger_id,role,approval_status"
      )
      .eq("id", userId)
      .single();

    if (error) throw error;

    return data;
  }

  function subscribe(table, callback) {
    if (realtimeChannel) {
      db.removeChannel(realtimeChannel);
    }

    realtimeChannel = db
      .channel("eZbai-live-" + currentUser.id)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table
        },
        callback
      )
      .subscribe();
  }

  // --------------------------------------------------
  // CUSTOMER LOGIN METHOD SELECTION
  // --------------------------------------------------

  function chooseCustomerMethod(method) {
    selectedMethod = method;

    $("accessError").textContent = "";

    const input = $("customerIdentifier");

    if (method === "phone") {
      $("accessTitle").textContent = "Continue with phone number";

      $("accessDescription").textContent =
        "Enter your mobile number to continue.";

      $("identifierLabel").childNodes[0].textContent =
        "Phone number";

      input.type = "tel";
      input.inputMode = "tel";
      input.autocomplete = "tel";
      input.placeholder = "09XXXXXXXXX";
    } else {
      $("accessTitle").textContent = "Continue with Messenger";

      $("accessDescription").textContent =
        "Enter your Messenger username or identifier.";

      $("identifierLabel").childNodes[0].textContent =
        "Messenger identifier";

      input.type = "text";
      input.inputMode = "text";
      input.autocomplete = "off";
      input.placeholder = "Your Messenger identifier";
    }

    input.value = "";

    show("customerAccess");
    input.focus();
  }

  $("phoneLoginBtn").addEventListener("click", () => {
    chooseCustomerMethod("phone");
  });

  $("messengerLoginBtn").addEventListener("click", () => {
    chooseCustomerMethod("messenger");
  });

  $("accessBackBtn").addEventListener("click", () => {
    $("accessError").textContent = "";
    show("welcome");
  });

  // --------------------------------------------------
  // CUSTOMER REGISTRATION AND ACCESS
  // --------------------------------------------------

  $("customerAccessForm").addEventListener("submit", async event => {
    event.preventDefault();

    const identifier = $("customerIdentifier").value.trim();
    const button = $("customerAccessSubmit");

    if (!selectedMethod || !identifier) return;

    button.disabled = true;
    button.textContent = "Please wait...";
    $("accessError").textContent = "";

    try {
      // Reuse the existing session whenever possible.
      if (!currentUser) {
        const { data: sessionData, error: sessionError } =
          await db.auth.getSession();

        if (sessionError) throw sessionError;

        if (sessionData.session) {
          currentUser = sessionData.session.user;
        }
      }

      // Create a new anonymous account only if necessary.
      if (!currentUser) {
        const { data, error } = await db.auth.signInAnonymously();

        if (error) throw error;

        currentUser = data.user;
      }

      // Register the selected identifier securely.
      const { error: registrationError } = await db.rpc(
        "register_customer_identifier",
        {
          p_method: selectedMethod,
          p_identifier: identifier
        }
      );

      if (registrationError) {
        throw registrationError;
      }

      currentRole = "customer";

      // Retrieve the newly updated customer profile.
      const profile = await getProfile(currentUser.id);

      if (profile.role !== "customer") {
        throw new Error("This account is not a customer account.");
      }

      if (profile.approval_status !== "approved") {
        throw new Error("Your account is not approved.");
      }

      await loadCustomer();

    } catch (error) {
      console.error("Customer registration:", error);

      $("accessError").textContent =
        error.message ||
        "Unable to continue. Please contact eZBai.";

    } finally {
      button.disabled = false;
      button.textContent = "Continue";
    }
  });

  // --------------------------------------------------
  // ADMIN LOGIN
  // --------------------------------------------------

  $("showAdminBtn").addEventListener("click", () => {
    $("loginError").textContent = "";
    show("adminLogin");
  });

  $("backBtn").addEventListener("click", () => {
    show("welcome");
  });

  $("adminForm").addEventListener("submit", async event => {
    event.preventDefault();

    $("loginError").textContent = "";

    try {
      const { data, error } = await db.auth.signInWithPassword({
        email: $("adminEmail").value.trim(),
        password: $("adminPassword").value
      });

      if (error) throw error;

      currentUser = data.user;

      const profile = await getProfile(currentUser.id);

      if (profile.role !== "admin") {
        await db.auth.signOut();
        currentUser = null;

        throw new Error(
          "This account does not have Admin permission."
        );
      }

      currentRole = "admin";

      await loadAdmin();

    } catch (error) {
      console.error("Admin login:", error);

      $("loginError").textContent =
        error.message || "Sign in failed.";
    }
  });

  // --------------------------------------------------
  // SIGN OUT
  // --------------------------------------------------

  $("signoutBtn").addEventListener("click", async () => {
    try {
      if (realtimeChannel) {
        await db.removeChannel(realtimeChannel);
      }

      realtimeChannel = null;
      currentUser = null;
      currentRole = null;
      currentConversation = null;
      selectedMethod = null;

      await db.auth.signOut();

      $("customerAccessForm").reset();
      $("customerSendForm").reset();
      $("adminForm").reset();
      $("customerMessages").innerHTML = "";
      $("adminMessages").innerHTML =
        '<div class="empty-state">Choose a customer to view messages.</div>';

      show("welcome");

    } catch (error) {
      console.error("Sign out:", error);
      status(error.message || "Unable to sign out.");
    }
  });

  // --------------------------------------------------
  // CUSTOMER CHAT
  // --------------------------------------------------

  async function loadCustomer() {
    if (!currentUser) {
      throw new Error("Customer session not found.");
    }

    const profile = await getProfile(currentUser.id);

    if (profile.role !== "customer") {
      throw new Error("Customer account required.");
    }

    if (profile.approval_status !== "approved") {
      throw new Error("Your account is not approved.");
    }

    if (!profile.phone && !profile.messenger_id) {
      show("welcome");
      return;
    }

    const { data: conversation, error } = await db
      .from("conversations")
      .select("id")
      .eq("customer_id", currentUser.id)
      .single();

    if (error) throw error;

    currentConversation = conversation.id;

    $("customerCode").textContent =
      profile.customer_code || "Customer";

    show("customerApp");

    await refreshCustomerMessages();

    subscribe("messages", payload => {
      if (
        payload.new &&
        payload.new.conversation_id === currentConversation
      ) {
        refreshCustomerMessages();
      }
    });
  }

  async function refreshCustomerMessages() {
    if (!currentConversation) return;

    const { data, error } = await db
      .from("messages")
      .select(
        "id,conversation_id,sender_id,content,created_at"
      )
      .eq("conversation_id", currentConversation)
      .order("created_at", { ascending: true });

    if (error) throw error;

    renderMessages(
      $("customerMessages"),
      data || [],
      currentUser.id
    );
  }

  $("customerSendForm").addEventListener("submit", async event => {
    event.preventDefault();

    const content = $("customerMessage").value.trim();

    if (!content || !currentConversation) return;

    $("customerMessage").value = "";

    const { error } = await db.from("messages").insert({
      conversation_id: currentConversation,
      sender_id: currentUser.id,
      content
    });

    if (error) {
      status(error.message);
      $("customerMessage").value = content;
    } else {
      await refreshCustomerMessages();
    }
  });

  // --------------------------------------------------
  // ADMIN INBOX
  // --------------------------------------------------

  async function loadAdmin() {
    show("adminApp");

    await refreshInbox();

    subscribe("messages", async () => {
      await refreshInbox();

      if (currentConversation) {
        await refreshAdminMessages();
      }
    });
  }

  async function refreshInbox() {
    const { data: conversations, error } = await db
      .from("conversations")
      .select("id,customer_id,last_message_at")
      .order("last_message_at", {
        ascending: false,
        nullsFirst: false
      });

    if (error) throw error;

    const ids = (conversations || []).map(c => c.customer_id);

    let profiles = [];

    if (ids.length) {
      const result = await db
        .from("profiles")
        .select("id,customer_code,phone,messenger_id")
        .in("id", ids);

      if (result.error) throw result.error;

      profiles = result.data || [];
    }

    const profileMap = Object.fromEntries(
      profiles.map(profile => [profile.id, profile])
    );

    const list = $("conversationList");

    list.innerHTML = "";

    $("inboxCount").textContent = conversations.length;

    if (!conversations.length) {
      list.innerHTML =
        '<div class="empty-state">No customer conversations yet.</div>';
      return;
    }

    for (const conversation of conversations) {
      const profile = profileMap[conversation.customer_id] || {};

      const contact = profile.phone
        ? "Phone: " + profile.phone
        : profile.messenger_id
          ? "Messenger: " + profile.messenger_id
          : "Identifier not registered";

      const heading =
        profile.phone ||
        profile.messenger_id ||
        profile.customer_code ||
        "Customer";

      const item = document.createElement("div");

      item.className =
        "conversation-item" +
        (currentConversation === conversation.id ? " active" : "");

      item.innerHTML = `
        <strong>${safeText(heading)}</strong>
        <small>
          ${safeText(profile.customer_code || "New account")}
          · ${safeText(contact)}
        </small>
      `;

      item.addEventListener("click", async () => {
        currentConversation = conversation.id;

        $("adminChatHeading").textContent = heading;

        $("adminSendForm").classList.remove("hidden");

        await refreshInbox();
        await refreshAdminMessages();
      });

      list.appendChild(item);
    }

    if (currentConversation) {
      const active = conversations.find(
        conversation => conversation.id === currentConversation
      );

      if (!active) {
        currentConversation = null;

        $("adminSendForm").classList.add("hidden");

        $("adminChatHeading").textContent =
          "Select a conversation";
      }
    }
  }

  async function refreshAdminMessages() {
    if (!currentConversation) return;

    const { data, error } = await db
      .from("messages")
      .select(
        "id,conversation_id,sender_id,content,created_at"
      )
      .eq("conversation_id", currentConversation)
      .order("created_at", { ascending: true });

    if (error) throw error;

    renderMessages(
      $("adminMessages"),
      data || [],
      currentUser.id
    );
  }

  $("adminSendForm").addEventListener("submit", async event => {
    event.preventDefault();

    const content = $("adminMessage").value.trim();

    if (!content || !currentConversation) return;

    $("adminMessage").value = "";

    const { error } = await db.from("messages").insert({
      conversation_id: currentConversation,
      sender_id: currentUser.id,
      content
    });

    if (error) {
      status(error.message);
      $("adminMessage").value = content;
    } else {
      await refreshAdminMessages();
    }
  });

  // --------------------------------------------------
  // RESTORE EXISTING SESSION
  // --------------------------------------------------

  async function restoreSession() {
    try {
      const { data, error } = await db.auth.getSession();

      if (error) throw error;

      const session = data.session;

      if (!session) {
        show("welcome");
        return;
      }

      currentUser = session.user;

      const profile = await getProfile(currentUser.id);

      currentRole = profile.role;

      if (profile.role === "admin") {
        await loadAdmin();
        return;
      }

      if (profile.role === "customer") {
        if (
          profile.approval_status === "approved" &&
          (profile.phone || profile.messenger_id)
        ) {
          await loadCustomer();
        } else {
          // Existing test accounts can register their identifier.
          show("welcome");
        }

        return;
      }

      throw new Error("Account type not recognized.");

    } catch (error) {
      console.error("Session restoration:", error);

      currentUser = null;
      currentRole = null;
      currentConversation = null;

      show("welcome");
      status("Unable to restore your session. Please try again.");
    }
  }

  // --------------------------------------------------
  // SERVICE WORKER
  // --------------------------------------------------

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker
        .register("./service-worker.js")
        .catch(console.warn);
    });
  }

  // Start the application.
  restoreSession();

})();
