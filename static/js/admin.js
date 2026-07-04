"use strict";

// ─────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────

function notify(msg) {
  alert(msg);
}

async function postJSON(url, body = {}) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.json();
}

async function postForm(url, formData) {
  const res = await fetch(url, { method: "POST", body: formData });
  return res.json();
}

function on(id, event, fn) {
  document.getElementById(id)?.addEventListener(event, fn);
}

// ─────────────────────────────────────────
// Run Matching
// ─────────────────────────────────────────

on("runMatchingBtn", "click", async function () {
  this.disabled = true;
  this.textContent = "در حال اجرا…";
  try {
    const result = await postJSON("/admin/run-matching");
    if (result.status === "ok") {
      notify("Matching انجام شد.");
      location.reload();
    } else {
      notify(result.message || "خطا در اجرای Matching");
    }
  } finally {
    this.disabled = false;
    this.textContent = "اجرای Match";
  }
});

// ─────────────────────────────────────────
// Reset Event
// ─────────────────────────────────────────

on("resetBtn", "click", async () => {
  if (!confirm("تمام Like و Star و Match حذف شوند؟")) return;
  const result = await postJSON("/admin/reset");
  if (result.status === "ok") {
    notify("Event ریست شد.");
    location.reload();
  }
});

// ─────────────────────────────────────────
// Save Settings
// ─────────────────────────────────────────

on("saveSettingsBtn", "click", async () => {
  const result = await postJSON("/admin/settings", {
    registration_open: document.getElementById("registrationOpen").value,
    matches_visible:   document.getElementById("matchesVisible").value,
  });
  if (result.status === "ok") notify("تنظیمات ذخیره شد.");
});

// ─────────────────────────────────────────
// Delete User
// ─────────────────────────────────────────

document.querySelectorAll(".delete-btn[data-id]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    if (!confirm(`کاربر #${btn.dataset.id} حذف شود؟`)) return;
    const result = await postJSON("/admin/users/delete", { id: btn.dataset.id });
    if (result.status === "ok") {
      location.reload();
    } else {
      notify(result.message || "خطا در حذف کاربر");
    }
  });
});

// ─────────────────────────────────────────
// User Modal
// ─────────────────────────────────────────

const modal       = document.getElementById("userModal");
const userForm     = document.getElementById("userForm");
const modalTitle   = document.getElementById("modalTitle");
const userIdInput  = document.getElementById("userId");
const submitBtn    = document.getElementById("submitUserBtn");

function openModal(title) {
  modalTitle.textContent = title;
  modal.classList.remove("hidden");
}

function closeModal() {
  modal.classList.add("hidden");
  userForm.reset();
  userIdInput.value = "";
  submitBtn.disabled = false;
  submitBtn.textContent = "ذخیره";
}

// Open for new user
on("newUserBtn", "click", () => openModal("افزودن کاربر"));

// Close triggers
on("closeModal",  "click", closeModal);
on("cancelModal", "click", closeModal);
modal?.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });

// Open for edit — fetch user data and fill form
document.querySelectorAll(".edit-btn[data-id]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const id  = btn.dataset.id;
    const res = await fetch(`/admin/users/${id}`);
    const u   = await res.json();

    const f = userForm;
    f.full_name.value  = u.full_name  ?? "";
    f.phone.value      = u.phone      ?? "";
    f.gender.value     = u.gender     ?? "male";
    f.age.value        = u.age        ?? "";
    f.occupation.value = u.occupation ?? "";
    f.education.value  = u.education  ?? "";
    f.bio.value        = u.bio        ?? "";
    f.tags.value        = u.tags      ?? "";
    f.is_admin.checked  = u.is_admin == 1;

    userIdInput.value = id;
    openModal("ویرایش کاربر");
  });
});

// Submit create / update
userForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const id  = userIdInput.value;
  const url = id ? `/admin/users/update/${id}` : "/admin/users/create";

  submitBtn.disabled = true;
  submitBtn.textContent = "در حال ذخیره…";

  try {
    const result = await postForm(url, new FormData(userForm));
    if (result.status === "ok") {
      closeModal();
      location.reload();
    } else {
      notify(result.message || "خطا در ذخیره‌سازی.");
    }
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "ذخیره";
  }
});