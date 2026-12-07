// ---- Core Configuration Tokens & Brand Palette ----
const C = {
  maroon: "#7A1125",
  maroonDark: "#570B1A",
  gold: "#C8961E",
  goldLight: "#E8C766",
  cream: "#FAF5EA",
  card: "#FFFDF8",
  ink: "#2A2018",
  inkSoft: "#6B5E50",
  line: "#E4D9C4",
  teal: "#1F6F62",
  tealBg: "#E4F0ED",
  ochre: "#B5651D",
  ochreBg: "#F5E6D6",
  maroonBg: "#F3E2E5",
  danger: "#A3271A",
  dangerBg: "#FBEAE7",
};

const ORGANIZATIONS = {
  Sinlaw: { label: "Sinlaw", color: C.maroon, bg: C.maroonBg },
  Haraya: { label: "Haraya", color: C.teal, bg: C.tealBg },
  "Himig Chorale": { label: "Himig Chorale", color: C.ochre, bg: C.ochreBg },
  "Calauan Christian Campus Ministry (C3M)": {
    label: "C3M",
    color: C.maroonDark,
    bg: C.maroonBg,
  },
  "BSIT Alliance": { label: "BSIT Alliance", color: C.teal, bg: C.tealBg },
  "BTLED Alliance": { label: "BTLED Alliance", color: C.ochre, bg: C.ochreBg },
  "BSENT Alliance": { label: "BSENT Alliance", color: C.maroon, bg: C.maroonBg },
};

// ---- System State Variables ----
let currentView = "home";
let currentTab = "ledger";
let bookings = [];
let selectedFilterOrg = "ALL";
let searchQuery = "";
let uiLayoutMode = "list";
let targetDeleteId = null;

let authenticatedStudent = null;
let authenticatedAdmin = null;

let systemConfig = {
  maxMinutes: 240,
  maintenanceMode: false,
};

// ---- Session Persistence Helpers ----
function saveSessionState() {
  if (authenticatedStudent) {
    sessionStorage.setItem("avr_student", JSON.stringify(authenticatedStudent));
    sessionStorage.removeItem("avr_admin");
  } else if (authenticatedAdmin) {
    sessionStorage.setItem("avr_admin", JSON.stringify(authenticatedAdmin));
    sessionStorage.removeItem("avr_student");
  } else {
    sessionStorage.removeItem("avr_student");
    sessionStorage.removeItem("avr_admin");
  }
}

function restoreSessionState() {
  try {
    const savedStudent = sessionStorage.getItem("avr_student");
    const savedAdmin = sessionStorage.getItem("avr_admin");
    if (savedStudent) {
      authenticatedStudent = JSON.parse(savedStudent);
      switchView("student");
      return true;
    }
    if (savedAdmin) {
      authenticatedAdmin = JSON.parse(savedAdmin);
      switchView("admin");
      return true;
    }
  } catch (err) {
    console.error("Session restore error:", err);
  }
  return false;
}

// ---- Formatting & Helpers ----
function toMinutes(t) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

function formatTime(t) {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${period}`;
}

function formatDate(d) {
  if (!d) return "";
  const date = new Date(d + "T00:00:00");
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function isPast(dateStr, endTime) {
  const now = new Date();
  const [year, month, day] = dateStr.split("-").map(Number);
  const [hours, minutes] = endTime.split(":").map(Number);
  return new Date(year, month - 1, day, hours, minutes, 0) < now;
}

function getDayOfWeekIndex(dateStr) {
  const day = new Date(dateStr + "T00:00:00").getDay();
  return day === 0 ? -1 : day - 1;
}

// ---- Supabase Data Engine ----
async function loadData() {
  if (!window.sbClient) return;
  const { data, error } = await window.sbClient
    .from("avr_bookings")
    .select("*")
    .order("date", { ascending: true });

  if (error) {
    console.error("Failed to load bookings:", error);
    bookings = [];
  } else {
    bookings = (data || [])
      .map((row) => ({
        id: row.id,
        date: row.date,
        start: row.start_time,
        end: row.end_time,
        organization: row.organization,
        venue: row.venue || "AVR",
        renter: row.renter,
        purpose: row.purpose,
        status: row.status,
        studentId: row.student_id,
      }))
      .sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? -1 : 1;
        return toMinutes(a.start) - toMinutes(b.start);
      });
  }

  renderFilters();
  renderLedger();
  renderQueue();
  calculateAnalytics();
  updateSidebarBadges();
}

function findConflict(date, start, end, venue) {
  const cleanVenue = venue.trim().toLowerCase();
  return bookings.find((b) => {
    if (
      b.status !== "APPROVED" ||
      b.date !== date ||
      b.venue.trim().toLowerCase() !== cleanVenue
    ) {
      return false;
    }
    return toMinutes(start) < toMinutes(b.end) && toMinutes(b.start) < toMinutes(end);
  });
}

function syncRoleNavigation() {
  const isAdmin = currentView === "admin";
  const isSuperAdmin =
    isAdmin && authenticatedAdmin && authenticatedAdmin.role === "super_admin";

  const queueBtn = document.getElementById("btn-tab-queue");
  const infoBtn = document.getElementById("btn-tab-info");
  const adminsBtn = document.getElementById("btn-tab-admins");

  if (queueBtn) {
    queueBtn.classList.toggle("hidden", !isAdmin);
    queueBtn.style.display = isAdmin ? "" : "none";
  }

  if (infoBtn) {
    infoBtn.classList.toggle("hidden", !isAdmin);
    infoBtn.style.display = isAdmin ? "" : "none";
  }

  if (adminsBtn) {
    adminsBtn.classList.toggle("hidden", !isSuperAdmin);
    adminsBtn.style.display = isSuperAdmin ? "" : "none";
  }
}

function applyStudentLockToForm() {
  if (currentView !== "student" || !authenticatedStudent) return;

  const renterInput = document.getElementById("form-renter");
  const orgSelect = document.getElementById("form-org");
  const profileBox = document.getElementById("sidebar-profile-box");

  if (renterInput) {
    renterInput.value = authenticatedStudent.name;
    renterInput.readOnly = true;
    renterInput.setAttribute("readonly", "true");
    renterInput.className =
      "w-full rounded-md px-3 py-2 text-sm bg-[#FAF5EA] border border-[#E4D9C4] text-[#2A2018] font-semibold cursor-not-allowed";
  }

  if (orgSelect && authenticatedStudent.organization) {
    orgSelect.value = authenticatedStudent.organization;
    orgSelect.disabled = true;
    orgSelect.className =
      "w-full rounded-md px-3 py-2 text-sm bg-[#FAF5EA] border border-[#E4D9C4] text-[#2A2018] font-semibold cursor-not-allowed";
  }

  if (profileBox) {
    const nameEl = document.getElementById("profile-name-text");
    const idEl = document.getElementById("profile-id-text");
    if (nameEl) nameEl.innerText = authenticatedStudent.name;
    if (idEl) idEl.innerText = authenticatedStudent.idNum;
    profileBox.classList.remove("hidden");
  }
}

// ---- View State Transitions ----
function switchView(target) {
  currentView = target;
  document.getElementById("auth-error")?.classList.add("hidden");
  document.getElementById("student-auth-error")?.classList.add("hidden");
  const searchEl = document.getElementById("search-input");
  if (searchEl) searchEl.value = "";
  searchQuery = "";
  hideFormMessages();

  document.getElementById("view-home")?.classList.toggle("hidden", target !== "home");
  document.getElementById("view-admin-auth")?.classList.toggle("hidden", target !== "admin-auth");
  document
    .getElementById("view-student-auth")
    ?.classList.toggle("hidden", target !== "student-auth");
  document
    .getElementById("view-shell")
    ?.classList.toggle("hidden", target !== "student" && target !== "admin");

  if (target === "student-auth") {
    setStudentAuthMode("login");
  }

  if (target === "student" || target === "admin") {
    saveSessionState();
    syncRoleNavigation();

    const printDraftBtn = document.getElementById("form-print-draft-btn");
    if (printDraftBtn) printDraftBtn.classList.toggle("hidden", target === "admin");

    const adminDeck = document.getElementById("admin-settings-panel");
    if (adminDeck) adminDeck.classList.toggle("hidden", target !== "admin");

    const renterInput = document.getElementById("form-renter");
    const orgSelect = document.getElementById("form-org");
    const profileBox = document.getElementById("sidebar-profile-box");

    if (target === "admin") {
      document.getElementById("nav-form-text").innerText = "Direct Booking";
      document.getElementById("form-heading-title").innerText =
        "Direct Organization Venue Booking";
      document.getElementById("form-heading-desc").innerText =
        "Directly schedule a confirmed organization meeting or event in a room or campus venue.";
      document.getElementById("form-success-msg").innerText =
        "Reservation confirmed and posted to the ledger.";
      document.getElementById("form-submit-btn").innerText = "Confirm Booking";

      if (orgSelect) {
        orgSelect.value = "";
        orgSelect.disabled = false;
        orgSelect.className =
          "w-full rounded-md px-3 py-2 text-sm bg-white border border-[#E4D9C4] text-[#2A2018]";
      }

      if (renterInput) {
        renterInput.value = "";
        renterInput.readOnly = false;
        renterInput.removeAttribute("readonly");
        renterInput.className =
          "w-full rounded-md px-3 py-2 text-sm bg-white border border-[#E4D9C4] text-[#2A2018]";
      }

      if (authenticatedAdmin && profileBox) {
        document.getElementById("profile-name-text").innerText = authenticatedAdmin.name;
        document.getElementById("profile-id-text").innerText = `${authenticatedAdmin.email} (${
          authenticatedAdmin.role === "super_admin" ? "SUPER ADMIN" : "ADMIN"
        })`;
        profileBox.classList.remove("hidden");
      }

      if (
        authenticatedAdmin?.role === "super_admin" &&
        typeof loadAdminAccountsList === "function"
      ) {
        loadAdminAccountsList();
      }
    } else {
      document.getElementById("nav-form-text").innerText = "Reserve Venue";
      document.getElementById("form-heading-title").innerText = "Organization Venue Reservation";
      document.getElementById("form-heading-desc").innerText =
        "Schedule an organization meeting or event. Mon - Sat, 7 AM - 7 PM.";
      document.getElementById("form-success-msg").innerText =
        "Reservation request submitted! Awaiting admin approval.";
      document.getElementById("form-submit-btn").innerText = "Submit Request";

      applyStudentLockToForm();
    }

    switchTab("ledger");
    loadData();
  }

  if (window.lucide) lucide.createIcons();
}

function switchTab(tabId) {
  const isAdmin = currentView === "admin";
  const isSuperAdmin = isAdmin && authenticatedAdmin?.role === "super_admin";

  if ((tabId === "queue" || tabId === "info") && !isAdmin) tabId = "ledger";
  if (tabId === "admins" && !isSuperAdmin) tabId = "ledger";

  currentTab = tabId;
  const tabTitles = {
    ledger: "Schedule Ledger",
    form: "Reserve Venue",
    queue: "Review Queue",
    info: "Analytics Dashboard",
    admins: "Manage Admin Accounts",
  };
  const titleEl = document.getElementById("active-tab-title");
  if (titleEl) titleEl.innerText = tabTitles[tabId] || "";

  ["ledger", "form", "queue", "info", "admins"].forEach((t) => {
    document.getElementById(`tab-content-${t}`)?.classList.toggle("hidden", tabId !== t);
    const btn = document.getElementById(`btn-tab-${t}`);
    if (!btn) return;

    const shouldHide =
      ((t === "queue" || t === "info") && !isAdmin) || (t === "admins" && !isSuperAdmin);

    const activeStyle =
      "flex items-center gap-2.5 text-xs sm:text-sm font-medium rounded-md px-3 sm:px-4 py-2 transition-colors duration-200 w-auto md:w-full whitespace-nowrap bg-white/10 text-white";
    const inactiveStyle =
      "flex items-center gap-2.5 text-xs sm:text-sm font-medium rounded-md px-3 sm:px-4 py-2 transition-colors duration-200 w-auto md:w-full whitespace-nowrap text-white/70 hover:bg-white/5 hover:text-white";

    btn.className = `${shouldHide ? "hidden " : ""}${t === tabId ? activeStyle : inactiveStyle}`;
    btn.style.display = shouldHide ? "none" : "";
  });

  if (tabId === "form" && currentView === "student") {
    applyStudentLockToForm();
  }
  if (tabId === "info" && isAdmin) calculateAnalytics();
  if (tabId === "admins" && isSuperAdmin && typeof loadAdminAccountsList === "function") {
    loadAdminAccountsList();
  }
  if (window.lucide) lucide.createIcons();
}

function updateSidebarBadges() {
  const badge = document.getElementById("sidebar-role-badge");
  const pendingCount = bookings.filter((b) => b.status === "PENDING").length;
  const approvedCount = bookings.filter((b) => b.status === "APPROVED").length;

  if (badge) {
    let roleLabel = "Student View";
    if (currentView === "admin") {
      roleLabel = authenticatedAdmin?.role === "super_admin" ? "Super Admin" : "Admin";
    }
    badge.innerText = `${roleLabel} · ${approvedCount} Active`;
    badge.style.backgroundColor =
      currentView === "admin" ? C.gold : "rgba(255,255,255,0.15)";
    badge.style.color = currentView === "admin" ? C.maroonDark : "#FFF";
  }

  const qBadge = document.getElementById("queue-count-badge");
  if (qBadge) {
    if (pendingCount > 0) {
      qBadge.innerText = pendingCount;
      qBadge.classList.remove("hidden");
    } else {
      qBadge.classList.add("hidden");
    }
  }
}

function toggleRecurringField(isChecked) {
  document.getElementById("recurring-until-wrapper")?.classList.toggle("hidden", !isChecked);
}

function logoutSession() {
  authenticatedStudent = null;
  authenticatedAdmin = null;
  saveSessionState();
  currentTab = "ledger";
  switchView("home");
}

function updateAdminConfig(action, value) {
  if (action === "hours") {
    systemConfig.maxMinutes = parseInt(value) * 60;
    document.getElementById("settings-hours-val").innerText = `${value}h`;
    const ruleText = document.getElementById("rules-max-hours-text");
    if (ruleText) ruleText.innerText = parseInt(value).toFixed(1);
  }

  if (action === "maintenance") {
    systemConfig.maintenanceMode = !systemConfig.maintenanceMode;
    const btn = document.getElementById("btn-toggle-maintenance");
    if (systemConfig.maintenanceMode) {
      btn.className =
        "w-full rounded-md py-1.5 text-xs font-semibold border flex items-center justify-center gap-2 bg-[#FBEAE7] border-[#A3271A] text-[#A3271A]";
      btn.innerHTML = `<i data-lucide="lock" class="w-3.5 h-3.5"></i> Requests Locked Down`;
    } else {
      btn.className =
        "w-full rounded-md py-1.5 text-xs font-semibold border flex items-center justify-center gap-2 bg-[#E4F0ED] border-[#1F6F62] text-[#1F6F62]";
      btn.innerHTML = `<i data-lucide="unlock" class="w-3.5 h-3.5"></i> Form Acceptances Active`;
    }
    if (window.lucide) lucide.createIcons();
  }
}

// ---- Student Sign-Up & Login (Supabase avr_users) ----
function setStudentAuthMode(mode) {
  const isSignup = mode === "signup";
  const titleEl = document.getElementById("student-auth-title");
  if (titleEl) titleEl.innerText = isSignup ? "Student Registration" : "Student Sign-In";

  document.getElementById("student-login-form")?.classList.toggle("hidden", isSignup);
  document.getElementById("student-signup-form")?.classList.toggle("hidden", !isSignup);

  const btnLogin = document.getElementById("btn-student-mode-login");
  const btnSignup = document.getElementById("btn-student-mode-signup");
  if (btnLogin) {
    btnLogin.className = !isSignup
      ? "py-1.5 rounded-md bg-[#1F6F62] text-white"
      : "py-1.5 rounded-md text-[#6B5E50]";
  }
  if (btnSignup) {
    btnSignup.className = isSignup
      ? "py-1.5 rounded-md bg-[#1F6F62] text-white"
      : "py-1.5 rounded-md text-[#6B5E50]";
  }
}

async function handleStudentSignup(e) {
  e.preventDefault();
  const idInput = document.getElementById("signup-student-id");
  const nameInput = document.getElementById("signup-student-name");
  const orgInput = document.getElementById("signup-student-org");
  const passInput = document.getElementById("signup-student-pass");
  const msgEl = document.getElementById("student-signup-msg");
  const btn = document.getElementById("btn-student-signup-submit");

  const idNum = idInput.value.trim().toUpperCase();
  const fullName = nameInput.value.trim();
  const organization = orgInput ? orgInput.value.trim() : "";
  const password = passInput.value;

  msgEl.classList.remove("hidden", "text-[#1F6F62]", "text-[#A3271A]");

  if (!idNum || !fullName || password.length < 6) {
    msgEl.classList.add("text-[#A3271A]");
    msgEl.innerText = "Fill all fields. Password must be at least 6 characters.";
    return;
  }

  btn.disabled = true;
  btn.innerText = "Saving...";

  const { data: existing } = await window.sbClient
    .from("avr_users")
    .select("id")
    .eq("identifier", idNum)
    .maybeSingle();

  if (existing) {
    btn.disabled = false;
    btn.innerText = "Register";
    msgEl.classList.add("text-[#A3271A]");
    msgEl.innerText = "Student ID already registered.";
    return;
  }

  const payload = {
    identifier: idNum,
    full_name: fullName,
    password: password,
    role: "student",
  };
  if (organization) payload.organization = organization;

  const { error } = await window.sbClient.from("avr_users").insert([payload]);

  btn.disabled = false;
  btn.innerText = "Register";

  if (error) {
    msgEl.classList.add("text-[#A3271A]");
    msgEl.innerText = "Registration failed: " + error.message;
    return;
  }

  idInput.value = "";
  nameInput.value = "";
  if (orgInput) orgInput.value = "";
  passInput.value = "";
  msgEl.classList.add("text-[#1F6F62]");
  msgEl.innerText = "Account created! Switching to Sign In...";

  setTimeout(() => {
    msgEl.classList.add("hidden");
    setStudentAuthMode("login");
    document.getElementById("student-id-input").value = idNum;
  }, 1000);
}

async function handleStudentAuth(e) {
  e.preventDefault();
  const typedId = document.getElementById("student-id-input").value.trim().toUpperCase();
  const typedPass = document.getElementById("student-pass-input").value;
  const errEl = document.getElementById("student-auth-error");

  errEl.classList.add("hidden");

  const { data, error } = await window.sbClient
    .from("avr_users")
    .select("*")
    .eq("identifier", typedId)
    .eq("role", "student")
    .maybeSingle();

  if (error || !data || data.password !== typedPass) {
    errEl.innerText = "Invalid Student ID or password.";
    errEl.classList.remove("hidden");
    return;
  }

  document.getElementById("student-id-input").value = "";
  document.getElementById("student-pass-input").value = "";
  authenticatedStudent = {
    name: data.full_name,
    idNum: data.identifier,
    organization: data.organization || "",
  };
  saveSessionState();
  switchView("student");
}

// ---- Print Summary Slip ----
function triggerFormPrintSummary() {
  hideFormMessages();

  const orgName = document.getElementById("form-org").value.trim();
  const venueName = document.getElementById("form-venue").value.trim();
  const rawDate = document.getElementById("form-date").value;
  const rawStart = document.getElementById("form-start").value;
  const rawEnd = document.getElementById("form-end").value;
  const renterName =
    currentView === "student" && authenticatedStudent
      ? authenticatedStudent.name
      : document.getElementById("form-renter").value.trim();
  const purposeText = document.getElementById("form-purpose").value.trim();

  if (!orgName || !venueName || !rawDate || !rawStart || !rawEnd || !renterName || !purposeText) {
    showFormError("Please fill out the form completely before printing a slip.");
    return;
  }

  const studentIdDisplay = authenticatedStudent ? authenticatedStudent.idNum : "N/A";
  const printArea = document.getElementById("print-slip-area");

  printArea.innerHTML = `
    <div style="font-family: Arial, sans-serif; padding: 20px; border: 3px double #000;">
      <div style="text-align: center; border-bottom: 2px solid #000; padding-bottom: 15px; margin-bottom: 20px;">
        <h2 style="margin: 0; font-size: 22px; text-transform: uppercase;">Polytechnic University of the Philippines</h2>
        <p style="margin: 3px 0; font-size: 14px;">Calauan Campus · Laguna</p>
        <h3 style="margin: 10px 0 0 0; font-size: 16px; letter-spacing: 1px; background: #000; color: #fff; padding: 4px 0;">ORGANIZATION VENUE & AVR RESERVATION SLIP</h3>
      </div>

      <table style="width: 100%; border-collapse: collapse; font-size: 14px; margin-bottom: 30px;">
        <tr><td style="padding: 6px; font-weight: bold; width: 35%;">Organization Name:</td><td style="padding: 6px; border-bottom: 1px solid #000;">${orgName}</td></tr>
        <tr><td style="padding: 6px; font-weight: bold;">Room / Meeting Location:</td><td style="padding: 6px; border-bottom: 1px solid #000;">${venueName}</td></tr>
        <tr><td style="padding: 6px; font-weight: bold;">Scheduled Date:</td><td style="padding: 6px; border-bottom: 1px solid #000;">${formatDate(rawDate)}</td></tr>
        <tr><td style="padding: 6px; font-weight: bold;">Allocated Time:</td><td style="padding: 6px; border-bottom: 1px solid #000;">${formatTime(rawStart)} to ${formatTime(rawEnd)}</td></tr>
        <tr><td style="padding: 6px; font-weight: bold;">Org Representative:</td><td style="padding: 6px; border-bottom: 1px solid #000;">${renterName}</td></tr>
        <tr><td style="padding: 6px; font-weight: bold;">Student ID Number:</td><td style="padding: 6px; border-bottom: 1px solid #000; font-family: monospace;">${studentIdDisplay}</td></tr>
        <tr><td style="padding: 6px; font-weight: bold; vertical-align: top;">Meeting Agenda / Purpose:</td><td style="padding: 6px; border-bottom: 1px solid #000; line-height: 1.4;">${purposeText}</td></tr>
      </table>

      <div style="margin-top: 50px; display: flex; justify-content: space-between; font-size: 13px;">
        <div style="width: 45%; text-align: center;">
          <div style="border-bottom: 1px solid #000; margin-bottom: 5px; height: 30px;"></div>
          <p style="margin: 0; font-weight: bold;">Org Representative Signature</p>
        </div>
        <div style="width: 45%; text-align: center;">
          <div style="border-bottom: 1px solid #000; margin-bottom: 5px; height: 30px;"></div>
          <p style="margin: 0; font-weight: bold;">Office of Student Affairs / Admin</p>
        </div>
      </div>
    </div>
  `;

  window.print();
}

// ---- Create Organization Venue Booking (Supabase avr_bookings) ----
async function handleCreateBooking(e) {
  e.preventDefault();
  hideFormMessages();

  if (currentView === "student" && systemConfig.maintenanceMode) {
    showFormError("System Notice: Venue reservations are temporarily locked due to maintenance.");
    return;
  }

  const isRecurring = document.getElementById("form-recurring-toggle").checked;
  const untilDateStr = document.getElementById("form-until-date").value;

  const lockedRepName =
    currentView === "student" && authenticatedStudent
      ? authenticatedStudent.name
      : document.getElementById("form-renter").value.trim();

  const lockedOrSelectedOrg =
    currentView === "student" && authenticatedStudent?.organization
      ? authenticatedStudent.organization
      : document.getElementById("form-org").value.trim();

  const baseEntry = {
    date: document.getElementById("form-date").value,
    start_time: document.getElementById("form-start").value,
    end_time: document.getElementById("form-end").value,
    organization: lockedOrSelectedOrg,
    venue: document.getElementById("form-venue").value.trim(),
    renter: lockedRepName,
    purpose: document.getElementById("form-purpose").value.trim(),
    status: currentView === "admin" ? "APPROVED" : "PENDING",
    student_id:
      currentView === "student" && authenticatedStudent
        ? authenticatedStudent.idNum
        : authenticatedAdmin?.email || "ADMIN_DIRECT",
  };

  if (
    !baseEntry.organization ||
    !baseEntry.venue ||
    !baseEntry.date ||
    !baseEntry.start_time ||
    !baseEntry.end_time ||
    !baseEntry.renter ||
    !baseEntry.purpose
  ) {
    showFormError("Fill in every field before submitting.");
    return;
  }

  if (isRecurring && !untilDateStr) {
    showFormError("Please select an end date for the weekly recurring schedule.");
    return;
  }

  const startMin = toMinutes(baseEntry.start_time);
  const endMin = toMinutes(baseEntry.end_time);

  if (startMin < toMinutes("07:00") || endMin > toMinutes("19:00")) {
    showFormError("Campus venues are open between 7:00 AM and 7:00 PM only.");
    return;
  }

  if (endMin <= startMin) {
    showFormError("End time must be after the start time.");
    return;
  }

  if (endMin - startMin > systemConfig.maxMinutes) {
    showFormError(`Bookings cannot exceed ${(systemConfig.maxMinutes / 60).toFixed(1)} hours.`);
    return;
  }

  const chosenDay = new Date(baseEntry.date + "T00:00:00").getDay();
  if (chosenDay === 0) {
    showFormError("Campus facilities are closed on Sundays.");
    return;
  }

  let targetDates = [baseEntry.date];
  if (isRecurring && baseEntry.status === "APPROVED") {
    let loopDate = new Date(baseEntry.date + "T00:00:00");
    const stopDate = new Date(untilDateStr + "T00:00:00");
    while (true) {
      loopDate.setDate(loopDate.getDate() + 7);
      if (loopDate > stopDate) break;
      const isoStr =
        loopDate.getFullYear() +
        "-" +
        String(loopDate.getMonth() + 1).padStart(2, "0") +
        "-" +
        String(loopDate.getDate()).padStart(2, "0");
      targetDates.push(isoStr);
    }
  }

  for (let d of targetDates) {
    const conflict = findConflict(d, baseEntry.start_time, baseEntry.end_time, baseEntry.venue);
    if (conflict) {
      showFormError(
        `Conflict on ${formatDate(d)} at ${baseEntry.venue}: Already reserved by ${conflict.organization} (${formatTime(conflict.start)} - ${formatTime(conflict.end)}).`
      );
      return;
    }
  }

  const rowsToInsert = targetDates.map((d) => ({ ...baseEntry, date: d }));

  const { error } = await window.sbClient.from("avr_bookings").insert(rowsToInsert);

  if (error) {
    showFormError("Database error: " + error.message);
    return;
  }

  if (currentView === "admin") {
    document.getElementById("form-org").value = "";
  }
  document.getElementById("form-venue").value = "";
  document.getElementById("form-date").value = "";
  document.getElementById("form-start").value = "";
  document.getElementById("form-end").value = "";
  document.getElementById("form-purpose").value = "";
  document.getElementById("form-recurring-toggle").checked = false;
  toggleRecurringField(false);
  applyStudentLockToForm();

  document.getElementById("form-success").classList.remove("hidden");
  setTimeout(() => document.getElementById("form-success").classList.add("hidden"), 4000);

  await loadData();
}

// ---- Admin Approve / Deny / Delete (Supabase) ----
async function approveRequest(id) {
  if (currentView !== "admin") return;
  const target = bookings.find((b) => b.id === id);
  if (!target) return;

  const conflict = findConflict(target.date, target.start, target.end, target.venue);
  if (conflict) {
    alert(
      `Cannot approve! Conflicts with ${conflict.organization} at ${target.venue} (${formatTime(conflict.start)} - ${formatTime(conflict.end)}).`
    );
    return;
  }

  const { error } = await window.sbClient
    .from("avr_bookings")
    .update({ status: "APPROVED" })
    .eq("id", id);

  if (error) {
    alert("Failed to approve: " + error.message);
    return;
  }

  await loadData();
}

async function denyRequest(id) {
  if (currentView !== "admin") return;
  const { error } = await window.sbClient.from("avr_bookings").delete().eq("id", id);
  if (error) {
    alert("Failed to remove record: " + error.message);
    return;
  }
  await loadData();
}

function showFormError(msg) {
  document.getElementById("form-error-msg").innerText = msg;
  document.getElementById("form-error").classList.remove("hidden");
}

function hideFormMessages() {
  document.getElementById("form-error")?.classList.add("hidden");
  document.getElementById("form-success")?.classList.add("hidden");
}

function handleSearch(val) {
  searchQuery = val.toLowerCase().trim();
  renderLedger();
}

function setFilter(org) {
  selectedFilterOrg = org;
  renderFilters();
  renderLedger();
}

function setUIMode(mode) {
  uiLayoutMode = mode;
  document.getElementById("btn-mode-list").className =
    mode === "list"
      ? "px-4 py-1.5 text-sm font-medium rounded bg-[#7A1125] text-white"
      : "px-4 py-1.5 text-sm font-medium rounded text-[#6B5E50]";
  document.getElementById("btn-mode-grid").className =
    mode === "grid"
      ? "px-4 py-1.5 text-sm font-medium rounded bg-[#7A1125] text-white"
      : "px-4 py-1.5 text-sm font-medium rounded text-[#6B5E50]";
  renderLedger();
}

// ---- Render Organization Filters, Ledger Table & Weekly Grid ----
function renderFilters() {
  const container = document.getElementById("filter-container");
  if (!container) return;

  container.innerHTML = ["ALL", ...Object.keys(ORGANIZATIONS)]
    .map((org) => {
      const isSelected = selectedFilterOrg === org;
      const shortLabel = org === "ALL" ? "ALL" : ORGANIZATIONS[org].label;
      return `<button type="button" onclick="setFilter('${org}')" class="text-xs font-mono font-bold tracking-wider rounded-full px-3.5 py-1.5 transition-all whitespace-nowrap shadow-sm" style="background-color: ${
        isSelected ? C.maroon : C.card
      }; color: ${isSelected ? "#FFF" : C.inkSoft}; border: 1px solid ${
        isSelected ? C.maroon : C.line
      };">${shortLabel}</button>`;
    })
    .join("");
}

function getFilteredData() {
  return bookings.filter((b) => {
    const matchesOrg = selectedFilterOrg === "ALL" || b.organization === selectedFilterOrg;
    const matchesSearch =
      b.organization.toLowerCase().includes(searchQuery) ||
      b.venue.toLowerCase().includes(searchQuery) ||
      b.renter.toLowerCase().includes(searchQuery) ||
      b.purpose.toLowerCase().includes(searchQuery) ||
      (b.studentId && b.studentId.toLowerCase().includes(searchQuery));
    return matchesOrg && matchesSearch;
  });
}

function renderLedger() {
  const wrapper = document.getElementById("ledger-wrapper");
  if (!wrapper) return;
  const dataset = getFilteredData();

  if (dataset.length === 0) {
    wrapper.innerHTML = `
      <div class="anim-fade-in w-full max-w-2xl mx-auto flex flex-col items-center justify-center rounded-2xl px-6 py-10 sm:px-10 sm:py-12 text-center bg-[#FFFDF8]/85 backdrop-blur-md border border-[#E4D9C4] ring-1 ring-[#C8961E]/25 shadow-sm mt-3">
        <div class="w-14 h-14 rounded-full bg-[#F3E2E5] border border-[#7A1125]/15 flex items-center justify-center text-[#7A1125] mb-4 shadow-xs">
          <i data-lucide="calendar-x" class="w-7 h-7"></i>
        </div>
        <h3 class="font-display text-2xl sm:text-3xl font-bold text-[#570B1A] leading-tight">No Organization Schedules</h3>
        <p class="text-xs sm:text-sm text-[#6B5E50] mt-2 max-w-md leading-relaxed">There are no active organization meeting or room reservations matching your current filter or search.</p>
        <button type="button" onclick="switchTab('form')" class="mt-5 px-4 py-2 rounded-lg bg-[#7A1125] hover:bg-[#570B1A] text-white text-xs font-semibold shadow-xs transition-colors inline-flex items-center gap-1.5">
          <i data-lucide="plus-circle" class="w-3.5 h-3.5 text-[#E8C766]"></i>
          <span>Reserve a Venue</span>
        </button>
      </div>`;
    if (window.lucide) lucide.createIcons();
    return;
  }
  
  if (uiLayoutMode === "list") {
    const tableRows = dataset
      .map((b, i) => {
        const orgMeta = ORGANIZATIONS[b.organization] || {
          label: b.organization,
          color: C.maroon,
          bg: C.maroonBg,
        };
        const idSub =
          b.studentId && !b.studentId.includes("@") && b.studentId !== "ADMIN_DIRECT"
            ? `<div class="text-[10px] text-[#6B5E50] font-mono">${b.studentId}</div>`
            : "";

        return `
        <tr class="border-b border-[#E4D9C4]" style="background-color: ${
          i % 2 === 0 ? C.card : "#FFFFFF"
        }; opacity: ${isPast(b.date, b.end) ? 0.5 : 1};">
          <td class="px-4 py-3 font-mono text-xs whitespace-nowrap">${formatDate(b.date)}</td>
          <td class="px-4 py-3 font-mono text-xs whitespace-nowrap">${formatTime(
            b.start
          )}–${formatTime(b.end)}</td>
          <td class="px-4 py-3 whitespace-nowrap">
            <span class="text-[10px] font-mono font-bold rounded-full px-2.5 py-0.5" style="background-color: ${
              orgMeta.bg
            }; color: ${orgMeta.color};">${b.organization}</span>
          </td>
          <td class="px-4 py-3 text-xs font-bold text-[#570B1A] whitespace-nowrap">${b.venue}</td>
          <td class="px-4 py-3 text-xs font-semibold text-[#2A2018]">
            <div>${b.renter}</div>
            ${idSub}
          </td>
          <td class="px-4 py-3 text-xs text-[#6B5E50] min-w-[150px] max-w-[280px] break-words">${
            b.purpose
          }</td>
          <td class="px-4 py-3 text-center whitespace-nowrap">${
            b.status === "PENDING"
              ? `<span class="text-[9px] font-mono border border-[#C8961E] bg-[#FAF5EA] text-[#B5651D] px-1.5 py-0.5 rounded">PENDING</span>`
              : `<span class="text-[9px] font-mono border border-[#1F6F62] bg-[#E4F0ED] text-[#1F6F62] px-1.5 py-0.5 rounded">CONFIRMED</span>`
          }</td>
          ${
            currentView === "admin"
              ? `<td class="px-4 py-3 text-right"><button type="button" onclick="openDeleteModal('${b.id}')" class="text-[#A3271A] p-1 rounded hover:bg-[#FBEAE7]"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button></td>`
              : ""
          }
        </tr>`;
      })
      .join("");

    wrapper.innerHTML = `
      <div class="anim-fade-in rounded-xl border border-[#E4D9C4] bg-[#FFFDF8] overflow-hidden">
        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="bg-[#F3E2E5] text-xs font-semibold text-[#570B1A]">
                <th class="px-4 py-3 whitespace-nowrap">Date</th>
                <th class="px-4 py-3 whitespace-nowrap">Time</th>
                <th class="px-4 py-3 whitespace-nowrap">Organization</th>
                <th class="px-4 py-3 whitespace-nowrap">Room / Location</th>
                <th class="px-4 py-3 whitespace-nowrap">Representative</th>
                <th class="px-4 py-3 whitespace-nowrap">Agenda / Purpose</th>
                <th class="px-4 py-3 text-center whitespace-nowrap">Status</th>
                ${currentView === "admin" ? '<th class="px-4 py-3"></th>' : ""}
              </tr>
            </thead>
            <tbody class="divide-y divide-[#E4D9C4]">${tableRows}</tbody>
          </table>
        </div>
      </div>`;
  } else {
    const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const dayColumnsHtml = days
      .map((dayName, dayIndex) => {
        const dayMatches = dataset.filter(
          (b) => b.status === "APPROVED" && getDayOfWeekIndex(b.date) === dayIndex
        );

        const blocksHtml = dayMatches
          .map((b) => {
            const orgMeta = ORGANIZATIONS[b.organization] || {
              label: b.organization,
              color: C.maroon,
              bg: C.maroonBg,
            };
            return `
            <div class="p-2.5 rounded-lg border text-left space-y-1 shadow-sm" style="background-color: ${
              orgMeta.bg
            }; border-color: ${orgMeta.color};">
              <div class="flex items-center justify-between">
                <span class="text-[9px] font-mono font-bold uppercase" style="color: ${
                  orgMeta.color
                }">${orgMeta.label}</span>
                ${
                  currentView === "admin"
                    ? `<button type="button" onclick="openDeleteModal('${b.id}')" class="text-[#A3271A] opacity-70 hover:opacity-100"><i data-lucide="x" class="w-2.5 h-2.5"></i></button>`
                    : ""
                }
              </div>
              <p class="text-[11px] font-bold text-[#2A2018] truncate">${b.venue}</p>
              <p class="text-[10px] font-mono text-[#6B5E50]">${formatTime(b.start)} - ${formatTime(
              b.end
            )}</p>
              <p class="text-[9px] text-[#6B5E50] italic line-clamp-1">"${b.purpose}"</p>
            </div>`;
          })
          .join("");

        return `
        <div class="flex-1 min-w-[200px] bg-white rounded-xl border border-[#E4D9C4] p-3 flex flex-col space-y-2.5">
          <h4 class="font-display font-bold text-sm text-[#570B1A] text-center border-b border-[#FAF5EA] pb-1.5">${dayName}</h4>
          <div class="flex-1 space-y-2 overflow-y-auto min-h-[260px]">
            ${
              blocksHtml ||
              '<p class="text-[10px] text-center text-[#6B5E50]/50 pt-8 italic">No meetings</p>'
            }
          </div>
        </div>`;
      })
      .join("");

    wrapper.innerHTML = `<div class="flex gap-3 overflow-x-auto pb-4 w-full">${dayColumnsHtml}</div>`;
  }

  if (window.lucide) lucide.createIcons();
}

function renderQueue() {
  const wrapper = document.getElementById("queue-wrapper");
  if (!wrapper) return;
  const pendings = bookings.filter((b) => b.status === "PENDING");

  if (pendings.length === 0) {
    wrapper.innerHTML = `
      <div class="flex flex-col items-center justify-center rounded-xl p-12 text-center bg-white/60 border-2 border-dashed border-[#1F6F62]/30">
        <div class="w-14 h-14 rounded-full bg-[#E4F0ED] flex items-center justify-center text-[#1F6F62] mb-4">
          <i data-lucide="check-circle" class="w-7 h-7"></i>
        </div>
        <h3 class="font-display text-2xl font-semibold text-[#1F6F62]">Inbox Clean</h3>
        <p class="text-sm text-[#6B5E50] mt-2">No pending organization reservation requests.</p>
      </div>`;
    if (window.lucide) lucide.createIcons();
    return;
  }

  wrapper.innerHTML =
    `<div class="space-y-3">` +
    pendings
      .map(
        (b) => `
      <div class="rounded-xl p-4 border border-[#E4D9C4] bg-[#FFFDF8] flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 shadow-sm">
        <div class="space-y-1 flex-1 min-w-0">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="text-[10px] font-mono uppercase font-bold px-2 py-0.5 rounded bg-[#F3E2E5] text-[#7A1125]">${
              b.organization
            }</span>
            <span class="text-xs font-bold text-[#570B1A]">${b.venue}</span>
            <span class="text-xs font-mono text-[#6B5E50]">${formatDate(b.date)} · ${formatTime(
          b.start
        )} - ${formatTime(b.end)}</span>
          </div>
          <div class="text-xs font-semibold text-[#2A2018]">Representative: ${b.renter} (${
          b.studentId || "N/A"
        })</div>
          <p class="text-xs text-[#6B5E50] italic break-words">"${b.purpose}"</p>
        </div>
        <div class="flex gap-2 w-full sm:w-auto shrink-0 justify-end">
          <button type="button" onclick="denyRequest('${
            b.id
          }')" class="text-xs font-medium px-3 py-1.5 border border-[#E4D9C4] rounded bg-[#FBEAE7] text-[#A3271A]">Deny</button>
          <button type="button" onclick="approveRequest('${
            b.id
          }')" class="text-xs font-medium px-4 py-1.5 rounded text-white bg-[#1F6F62]">Approve</button>
        </div>
      </div>`
      )
      .join("") +
    `</div>`;

  if (window.lucide) lucide.createIcons();
}

function calculateAnalytics() {
  const approveds = bookings.filter((b) => b.status === "APPROVED");
  const totalBookings = approveds.length;

  let totalMinutesSum = 0;
  let orgCounts = {};
  Object.keys(ORGANIZATIONS).forEach((org) => {
    orgCounts[org] = 0;
  });

  approveds.forEach((b) => {
    totalMinutesSum += toMinutes(b.end) - toMinutes(b.start);
    if (orgCounts[b.organization] !== undefined) {
      orgCounts[b.organization]++;
    }
  });

  const utilizationHours = (totalMinutesSum / 60).toFixed(1);
  const pendingCount = bookings.filter((b) => b.status === "PENDING").length;

  let topOrg = "None";
  let maxVal = 0;
  Object.keys(orgCounts).forEach((k) => {
    if (orgCounts[k] > maxVal) {
      maxVal = orgCounts[k];
      topOrg = ORGANIZATIONS[k].label;
    }
  });

  const metricsGrid = document.getElementById("analytics-grid-metrics");
  if (metricsGrid) {
    metricsGrid.innerHTML = `
      <div class="rounded-xl p-6 bg-white/70 border border-[#E4D9C4] shadow-sm"><p class="text-xs uppercase font-mono text-[#6B5E50] font-semibold">Confirmed</p><h3 class="font-display text-3xl font-bold text-[#570B1A] mt-2">${totalBookings}</h3><p class="text-xs text-[#6B5E50] mt-1">Org sessions</p></div>
      <div class="rounded-xl p-6 bg-white/70 border border-[#E4D9C4] shadow-sm"><p class="text-xs uppercase font-mono text-[#6B5E50] font-semibold">Utilization</p><h3 class="font-display text-3xl font-bold text-[#1F6F62] mt-2">${utilizationHours}h</h3><p class="text-xs text-[#6B5E50] mt-1">Total room hours</p></div>
      <div class="rounded-xl p-6 bg-white/70 border border-[#E4D9C4] shadow-sm"><p class="text-xs uppercase font-mono text-[#6B5E50] font-semibold">Pending</p><h3 class="font-display text-3xl font-bold text-[#B5651D] mt-2">${pendingCount}</h3><p class="text-xs text-[#6B5E50] mt-1">Awaiting review</p></div>
      <div class="rounded-xl p-6 bg-white/70 border border-[#E4D9C4] shadow-sm"><p class="text-xs uppercase font-mono text-[#6B5E50] font-semibold">Most Active Org</p><h3 class="font-display text-2xl font-bold text-[#7A1125] mt-2 truncate">${topOrg}</h3><p class="text-xs text-[#6B5E50] mt-1">Top booking org</p></div>`;
  }

  const chartContainer = document.getElementById("dept-distribution-chart");
  if (chartContainer) {
    const maxCount = Math.max(...Object.values(orgCounts), 1);
    chartContainer.innerHTML = Object.keys(orgCounts)
      .map((k) => {
        const pct = ((orgCounts[k] / maxCount) * 100).toFixed(0);
        const orgConf = ORGANIZATIONS[k];
        return `
        <div class="space-y-1">
          <div class="flex justify-between text-xs font-mono"><span>${orgConf.label}</span><span class="font-bold">${orgCounts[k]} bookings</span></div>
          <div class="w-full h-2.5 bg-[#FAF5EA] rounded-full overflow-hidden">
            <div class="h-full rounded-full transition-all duration-500" style="width: ${pct}%; background-color: ${orgConf.color};"></div>
          </div>
        </div>`;
      })
      .join("");
  }
}

function exportLedgerToCSV() {
  const activeRows = getFilteredData();
  if (activeRows.length === 0) {
    alert("No reservations to export.");
    return;
  }

  let csvContent = "data:text/csv;charset=utf-8,";
  csvContent +=
    "Date,Start Time,End Time,Organization,Room / Location,Representative,Student ID,Purpose,Status\r\n";

  activeRows.forEach((b) => {
    const row = [
      `"${formatDate(b.date)}"`,
      `"${formatTime(b.start)}"`,
      `"${formatTime(b.end)}"`,
      `"${b.organization.replace(/"/g, '""')}"`,
      `"${b.venue.replace(/"/g, '""')}"`,
      `"${b.renter.replace(/"/g, '""')}"`,
      `"${b.studentId || "N/A"}"`,
      `"${b.purpose.replace(/"/g, '""')}"`,
      `"${b.status}"`,
    ].join(",");
    csvContent += row + "\r\n";
  });

  const downloadLink = document.createElement("a");
  downloadLink.setAttribute("href", encodeURI(csvContent));
  downloadLink.setAttribute(
    "download",
    `PUP_Org_Venue_Schedule_${new Date().toISOString().slice(0, 10)}.csv`
  );
  document.body.appendChild(downloadLink);
  downloadLink.click();
  document.body.removeChild(downloadLink);
}

function openDeleteModal(id) {
  targetDeleteId = id;
  const b = bookings.find((item) => item.id === id);
  if (!b) return;
  document.getElementById(
    "delete-modal-text"
  ).innerText = `${b.organization} (${b.venue}) on ${formatDate(b.date)}, ${formatTime(
    b.start
  )}–${formatTime(b.end)}. This cannot be undone.`;
  document.getElementById("confirm-delete-btn").onclick = async () => {
    await denyRequest(targetDeleteId);
    closeDeleteModal();
  };
  document.getElementById("delete-modal").classList.remove("hidden");
}

function closeDeleteModal() {
  document.getElementById("delete-modal").classList.add("hidden");
  targetDeleteId = null;
}

function startRealTimeClock() {
  function update() {
    const now = new Date();
    const timeString = now.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    });
    const dateString = now.toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });

    ["home", "student", "admin", "sidebar"].forEach((prefix) => {
      const tEl = document.getElementById(`${prefix}-time`);
      const dEl = document.getElementById(`${prefix}-date`);
      if (tEl) tEl.innerText = timeString;
      if (dEl) dEl.innerText = dateString;
    });
  }

  update();
  setInterval(update, 1000);
}

// Expose global functions for HTML inline handlers
window.switchView = switchView;
window.switchTab = switchTab;
window.setStudentAuthMode = setStudentAuthMode;
window.handleStudentSignup = handleStudentSignup;
window.handleStudentAuth = handleStudentAuth;
window.handleCreateBooking = handleCreateBooking;
window.approveRequest = approveRequest;
window.denyRequest = denyRequest;
window.handleSearch = handleSearch;
window.setFilter = setFilter;
window.setUIMode = setUIMode;
window.toggleRecurringField = toggleRecurringField;
window.logoutSession = logoutSession;
window.updateAdminConfig = updateAdminConfig;
window.triggerFormPrintSummary = triggerFormPrintSummary;
window.exportLedgerToCSV = exportLedgerToCSV;
window.openDeleteModal = openDeleteModal;
window.closeDeleteModal = closeDeleteModal;

// Initialize
window.addEventListener("DOMContentLoaded", () => {
  startRealTimeClock();
  if (!restoreSessionState()) {
    loadData();
  }
  if (window.lucide) lucide.createIcons();
});