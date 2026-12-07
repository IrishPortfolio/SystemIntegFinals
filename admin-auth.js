// ================================================================
//  admin-auth.js  —  AVR & Org Venue Scheduler
//  Admin & Super Admin Authentication + Role Management (Supabase)
// ================================================================

async function handleAdminLogin(e) {
  e.preventDefault();

  const emailEl = document.getElementById("admin-email-input");
  const passEl = document.getElementById("admin-pass-input");
  const errEl = document.getElementById("auth-error");
  const btn = document.getElementById("btn-admin-login-submit");

  const email = emailEl ? emailEl.value.trim().toLowerCase() : "";
  const password = passEl ? passEl.value : "";

  if (errEl) errEl.classList.add("hidden");

  if (!email || !password) {
    if (errEl) {
      errEl.textContent = "Please enter both email and password.";
      errEl.classList.remove("hidden");
    }
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = "Signing in...";
  }

  const { data, error } = await window.sbClient
    .from("avr_users")
    .select("id, identifier, full_name, password, role")
    .eq("identifier", email)
    .in("role", ["admin", "super_admin"])
    .maybeSingle();

  if (btn) {
    btn.disabled = false;
    btn.textContent = "Sign In";
  }

  if (error || !data || data.password !== password) {
    if (errEl) {
      errEl.textContent = "Invalid admin email or password.";
      errEl.classList.remove("hidden");
    }
    if (passEl) passEl.value = "";
    return;
  }

  authenticatedAdmin = {
    id: data.id,
    email: data.identifier,
    name: data.full_name,
    role: data.role,
  };

  if (emailEl) emailEl.value = "";
  if (passEl) passEl.value = "";

  switchView("admin");
}

async function handleCreateAdminAccount(e) {
  e.preventDefault();

  if (!authenticatedAdmin || authenticatedAdmin.role !== "super_admin") {
    alert("Access denied: Only Super Admin can create new admin accounts.");
    return;
  }

  const nameEl = document.getElementById("new-admin-name");
  const emailEl = document.getElementById("new-admin-email");
  const passEl = document.getElementById("new-admin-pass");
  const msgEl = document.getElementById("create-admin-msg");
  const btn = document.getElementById("btn-create-admin-submit");

  const fullName = nameEl ? nameEl.value.trim() : "";
  const email = emailEl ? emailEl.value.trim().toLowerCase() : "";
  const password = passEl ? passEl.value : "";

  msgEl.classList.remove("hidden", "bg-[#E4F0ED]", "text-[#1F6F62]", "bg-[#FBEAE7]", "text-[#A3271A]");

  if (!fullName || !email || password.length < 6) {
    msgEl.classList.add("bg-[#FBEAE7]", "text-[#A3271A]");
    msgEl.textContent = "Fill all fields. Password must be at least 6 characters.";
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = "Creating...";
  }

  const { data: existing } = await window.sbClient
    .from("avr_users")
    .select("id")
    .eq("identifier", email)
    .maybeSingle();

  if (existing) {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Create Admin Account";
    }
    msgEl.classList.add("bg-[#FBEAE7]", "text-[#A3271A]");
    msgEl.textContent = "That email is already registered.";
    return;
  }

  const { error } = await window.sbClient.from("avr_users").insert([
    {
      identifier: email,
      full_name: fullName,
      password: password,
      role: "admin",
    },
  ]);

  if (btn) {
    btn.disabled = false;
    btn.textContent = "Create Admin Account";
  }

  if (error) {
    msgEl.classList.add("bg-[#FBEAE7]", "text-[#A3271A]");
    msgEl.textContent = "Failed to create admin: " + error.message;
    return;
  }

  nameEl.value = "";
  emailEl.value = "";
  passEl.value = "";

  msgEl.classList.add("bg-[#E4F0ED]", "text-[#1F6F62]");
  msgEl.textContent = `Admin account created for ${email}.`;

  await loadAdminAccountsList();
}

async function loadAdminAccountsList() {
  const container = document.getElementById("admin-accounts-list");
  if (!container) return;

  const { data, error } = await window.sbClient
    .from("avr_users")
    .select("identifier, full_name, role, created_at")
    .in("role", ["admin", "super_admin"])
    .order("created_at", { ascending: true });

  if (error || !data) {
    container.innerHTML = `<p class="text-[#A3271A]">Unable to load admin accounts.</p>`;
    return;
  }

  container.innerHTML = data
    .map(
      (u) => `
      <div class="flex items-center justify-between p-3 rounded-lg bg-[#FAF5EA] border border-[#E4D9C4]">
        <div>
          <div class="font-semibold text-[#2A2018]">${u.full_name}</div>
          <div class="font-mono text-[11px] text-[#6B5E50]">${u.identifier}</div>
        </div>
        <span class="font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
          u.role === "super_admin"
            ? "bg-[#570B1A] text-[#E8C766]"
            : "bg-[#E4F0ED] text-[#1F6F62]"
        }">${u.role === "super_admin" ? "Super Admin" : "Admin"}</span>
      </div>
    `
    )
    .join("");
}

window.handleAdminLogin = handleAdminLogin;
window.handleCreateAdminAccount = handleCreateAdminAccount;
window.loadAdminAccountsList = loadAdminAccountsList;