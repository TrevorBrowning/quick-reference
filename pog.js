(() => {
  "use strict";
  const firebaseConfig = {
    apiKey: "AIzaSyAW2nGFyxPuub3-YUlVjJh3AEBLr9B-TcI",

    authDomain: "quickreference-f3995.firebaseapp.com",

    projectId: "quickreference-f3995",

    storageBucket: "quickreference-f3995.firebasestorage.app",

    messagingSenderId: "264548376740",

    appId: "1:264548376740:web:b9358c816ce244fe8b0631",

    measurementId: "G-QRXEB3WQ5L",
  };

  // 2. SHA-256 HASHES OF ALLOWED EMPLOYEE IDS
  const ALLOWED_EMPLOYEE_HASHES = [
    "b844926509a5921f6c056ea174342c6c05b6279e1f01115f510aecd7f6466bc2",
  ];

  const EMPLOYEE_STORAGE_KEY = "quick-reference-employee-id-v1";

  // Initialize Firebase
  if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
  }
  const db = firebase.firestore();

  const appLockScreen = document.getElementById("appLockScreen");
  const appShell = document.getElementById("appShell");
  const appLockForm = document.getElementById("appLockForm");
  const appAccessCodeInput = document.getElementById("appAccessCodeInput");
  const appLockError = document.getElementById("appLockError");
  const appUnlockButton = document.getElementById("appUnlockButton");
  const lockAppButton = document.getElementById("lockAppButton");

  const pogList = document.getElementById("pogList");
  const pogCount = document.getElementById("pogCount");
  const dashTotal = document.getElementById("dashTotal");
  const dashCurrent = document.getElementById("dashCurrent");
  const dashOverdue = document.getElementById("dashOverdue");
  const dashNever = document.getElementById("dashNever");
  const pogSearch = document.getElementById("pogSearch");
  const pogSort = document.getElementById("pogSort");
  const statusMessage = document.getElementById("statusMessage");

  const toggleAddPogButton = document.getElementById("toggleAddPogButton");
  const addPogForm = document.getElementById("addPogForm");
  const cancelAddPogButton = document.getElementById("cancelAddPogButton");
  const submitAddPogButton = document.getElementById("submitAddPogButton");
  const newPogNumberInput = document.getElementById("newPogNumber");
  const newPogNameInput = document.getElementById("newPogName");
  const newPogDateInput = document.getElementById("newPogDate");

  let activeEmployeeId = "";
  let unsubscribePogs = null;
  let pogsData = [];
  let searchQuery = "";
  let sortMode = "never";

  const text = (val) => String(val ?? "").trim();

  function getTodayLocalString() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function parseLocalDate(dateString) {
    if (!dateString) return null;
    const parts = String(dateString).split("-");
    if (parts.length === 3) {
      const year = Number(parts[0]);
      const month = Number(parts[1]) - 1;
      const day = Number(parts[2]);
      if (!Number.isNaN(year) && !Number.isNaN(month) && !Number.isNaN(day)) {
        return new Date(year, month, day);
      }
    }
    const fallback = new Date(dateString);
    return Number.isNaN(fallback.getTime()) ? null : fallback;
  }

  async function sha256Hex(value) {
    const data = new TextEncoder().encode(value);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    return [...new Uint8Array(hashBuffer)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  async function isAuthorizedId(empId) {
    const clean = text(empId);
    if (!clean) return false;
    if (!ALLOWED_EMPLOYEE_HASHES.length) return false;
    const digest = await sha256Hex(clean);
    return ALLOWED_EMPLOYEE_HASHES.includes(digest);
  }

  function getSharedPlanogramsCollection() {
    return db.collection("stores").doc("shared").collection("planograms");
  }

  function showLockScreen(errorMsg = "") {
    if (unsubscribePogs) {
      unsubscribePogs();
      unsubscribePogs = null;
    }
    activeEmployeeId = "";
    pogsData = [];
    appShell.hidden = true;
    appLockScreen.hidden = false;

    if (errorMsg) {
      appLockError.textContent = errorMsg;
      appLockError.hidden = false;
    } else {
      appLockError.hidden = true;
    }
    appAccessCodeInput.focus();
  }

  function showUnlockedApp() {
    appLockError.hidden = true;
    appLockScreen.hidden = true;
    appShell.hidden = false;
  }

  function toDocId(pogNumber) {
    return text(pogNumber).replaceAll("/", "-") || "";
  }

  function setAddFormOpen(open) {
    addPogForm.hidden = !open;
    toggleAddPogButton.setAttribute("aria-expanded", String(open));
    if (open) {
      newPogNumberInput.focus();
    } else {
      addPogForm.reset();
    }
  }

  function resetForNextPog() {
    newPogNumberInput.value = "";
    newPogNameInput.value = "";
    newPogNumberInput.focus();
  }

  function getDaysAgo(dateString) {
    const target = parseLocalDate(dateString);
    if (!target) return null;
    const today = parseLocalDate(getTodayLocalString());
    const diffTime = today - target;
    return Math.max(0, Math.floor(diffTime / (1000 * 60 * 60 * 24)));
  }

  function getStatus(dateString) {
    const days = getDaysAgo(dateString);
    if (days === null) return { label: "Never Updated", class: "gray" };
    if (days === 0) return { label: "Updated today", class: "green" };
    if (days <= 30) return { label: `Updated ${days}d ago`, class: "green" };
    if (days <= 60) return { label: `Updated ${days}d ago`, class: "yellow" };
    return { label: `Overdue (${days}d ago)`, class: "red" };
  }

  function updateDashboard() {
    const total = pogsData.length;
    let current = 0,
      overdue = 0,
      never = 0;

    pogsData.forEach((p) => {
      const days = getDaysAgo(p.lastUpdated);
      if (days === null) never++;
      else if (days <= 30) current++;
      else overdue++;
    });

    dashTotal.textContent = total;
    dashCurrent.textContent = current;
    dashOverdue.textContent = overdue;
    dashNever.textContent = never;
    pogCount.textContent = `${total} POGs`;
  }

  function renderPogs() {
    pogList.replaceChildren();
    updateDashboard();

    if (!pogsData.length) {
      pogList.appendChild(
        document.createTextNode(
          "No shared planograms yet. Tap + Add POG to add one.",
        ),
      );
      return;
    }

    const query = searchQuery.toLowerCase();
    const filtered = pogsData.filter((p) => {
      const num = text(p.pogNumber).toLowerCase();
      const name = text(p.pogName).toLowerCase();
      return num.includes(query) || name.includes(query);
    });

    filtered.sort((a, b) => {
      const dateA = parseLocalDate(a.lastUpdated);
      const dateB = parseLocalDate(b.lastUpdated);

      if (sortMode === "never") {
        if (!dateA && !dateB) return 0;
        if (!dateA) return -1;
        if (!dateB) return 1;
        return dateA - dateB;
      } else if (sortMode === "oldest") {
        if (!dateA && !dateB) return 0;
        if (!dateA) return 1;
        if (!dateB) return -1;
        return dateA - dateB;
      } else if (sortMode === "newest") {
        if (!dateA && !dateB) return 0;
        if (!dateA) return 1;
        if (!dateB) return -1;
        return dateB - dateA;
      } else if (sortMode === "number") {
        return text(a.pogNumber).localeCompare(text(b.pogNumber), undefined, {
          numeric: true,
        });
      }
      return 0;
    });

    if (!filtered.length) {
      pogList.appendChild(
        document.createTextNode("No planograms match your search."),
      );
      return;
    }

    const todayStr = getTodayLocalString();

    filtered.forEach((pog) => {
      const card = document.createElement("article");
      card.className = "entry";

      const top = document.createElement("div");
      top.className = "entry-top";

      const numSpan = document.createElement("span");
      numSpan.className = "entry-number";
      numSpan.textContent = text(pog.pogNumber);

      const nameP = document.createElement("p");
      nameP.className = "entry-description";
      nameP.textContent = text(pog.pogName);

      top.appendChild(numSpan);
      top.appendChild(nameP);
      card.appendChild(top);

      const status = getStatus(pog.lastUpdated);
      const footer = document.createElement("div");
      footer.className = "pog-card-footer";

      const infoDiv = document.createElement("div");
      infoDiv.className = "pog-date-info";
      const statusBadge = document.createElement("span");
      statusBadge.className = `pog-status ${status.class}`;
      statusBadge.textContent = pog.lastUpdated
        ? `${status.label} (${pog.lastUpdated})`
        : status.label;
      infoDiv.appendChild(statusBadge);
      footer.appendChild(infoDiv);

      const actionsDiv = document.createElement("div");
      actionsDiv.className = "pog-actions";

      const dateInput = document.createElement("input");
      dateInput.type = "date";
      dateInput.className = "pog-date-input";
      dateInput.value = pog.lastUpdated || todayStr;

      const updateBtn = document.createElement("button");
      updateBtn.type = "button";
      updateBtn.className = "btn-primary";

      const syncSaveButtonLabel = () => {
        updateBtn.textContent =
          dateInput.value && dateInput.value !== todayStr
            ? "Save Date"
            : "Update Today";
      };
      syncSaveButtonLabel();

      dateInput.addEventListener("change", syncSaveButtonLabel);

      const clearDateBtn = document.createElement("button");
      clearDateBtn.type = "button";
      clearDateBtn.className = "btn-secondary";
      clearDateBtn.textContent = "Clear Date";
      clearDateBtn.disabled = !pog.lastUpdated;

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "btn-delete";
      deleteBtn.textContent = "Delete";

      updateBtn.addEventListener("click", async () => {
        if (!(await isAuthorizedId(activeEmployeeId))) {
          showLockScreen("Session expired. Enter a valid Employee ID.");
          return;
        }
        const selectedDate = dateInput.value || getTodayLocalString();
        try {
          updateBtn.disabled = true;
          clearDateBtn.disabled = true;
          deleteBtn.disabled = true;
          updateBtn.textContent = "Saving...";

          await getSharedPlanogramsCollection().doc(pog.id).update({
            lastUpdated: selectedDate,
            updatedBy: activeEmployeeId,
          });

          statusMessage.textContent = `Synced POG ${pog.pogNumber} · Date set to ${selectedDate}`;
        } catch (err) {
          window.alert("Failed to update in Firebase: " + err.message);
        } finally {
          updateBtn.disabled = false;
          clearDateBtn.disabled = false;
          deleteBtn.disabled = false;
          syncSaveButtonLabel();
        }
      });

      clearDateBtn.addEventListener("click", async () => {
        if (!(await isAuthorizedId(activeEmployeeId))) {
          showLockScreen("Session expired. Enter a valid Employee ID.");
          return;
        }

        const confirmed = window.confirm(
          `Clear the update date for POG ${text(pog.pogNumber)} (${text(pog.pogName)})?`,
        );
        if (!confirmed) return;

        try {
          updateBtn.disabled = true;
          clearDateBtn.disabled = true;
          deleteBtn.disabled = true;
          clearDateBtn.textContent = "Clearing...";

          await getSharedPlanogramsCollection().doc(pog.id).update({
            lastUpdated: null,
            updatedBy: activeEmployeeId,
          });

          statusMessage.textContent = `Cleared date for POG ${pog.pogNumber}`;
        } catch (err) {
          window.alert("Failed to clear date in Firebase: " + err.message);
          updateBtn.disabled = false;
          clearDateBtn.disabled = false;
          deleteBtn.disabled = false;
          clearDateBtn.textContent = "Clear Date";
        }
      });

      deleteBtn.addEventListener("click", async () => {
        if (!(await isAuthorizedId(activeEmployeeId))) {
          showLockScreen("Session expired. Enter a valid Employee ID.");
          return;
        }

        const confirmed = window.confirm(
          `Delete POG ${text(pog.pogNumber)} (${text(pog.pogName)})? This removes it for everyone.`,
        );
        if (!confirmed) return;

        try {
          updateBtn.disabled = true;
          clearDateBtn.disabled = true;
          deleteBtn.disabled = true;
          deleteBtn.textContent = "Deleting...";

          await getSharedPlanogramsCollection().doc(pog.id).delete();

          statusMessage.textContent = `Deleted shared POG ${pog.pogNumber}`;
        } catch (err) {
          window.alert("Failed to delete POG in Firebase: " + err.message);
          updateBtn.disabled = false;
          clearDateBtn.disabled = false;
          deleteBtn.disabled = false;
          deleteBtn.textContent = "Delete";
        }
      });

      actionsDiv.appendChild(dateInput);
      actionsDiv.appendChild(updateBtn);
      actionsDiv.appendChild(clearDateBtn);
      actionsDiv.appendChild(deleteBtn);
      footer.appendChild(actionsDiv);

      card.appendChild(footer);
      pogList.appendChild(card);
    });
  }

  async function unlockWithEmployeeId(empId, persist = true) {
    const cleanId = text(empId).replaceAll("/", "");
    if (!cleanId) return;

    appUnlockButton.disabled = true;
    appUnlockButton.textContent = "Checking...";

    const allowed = await isAuthorizedId(cleanId);
    appUnlockButton.disabled = false;
    appUnlockButton.textContent = "Unlock App";

    if (!allowed) {
      try {
        localStorage.removeItem(EMPLOYEE_STORAGE_KEY);
      } catch (_) {}
      showLockScreen("Invalid or unauthorized Employee ID.");
      return;
    }

    if (unsubscribePogs) {
      unsubscribePogs();
      unsubscribePogs = null;
    }

    activeEmployeeId = cleanId;

    if (persist) {
      try {
        localStorage.setItem(EMPLOYEE_STORAGE_KEY, cleanId);
      } catch (_) {}
    }

    showUnlockedApp();

    unsubscribePogs = getSharedPlanogramsCollection().onSnapshot(
      (snapshot) => {
        pogsData = [];
        snapshot.forEach((doc) => {
          pogsData.push({ id: doc.id, ...doc.data() });
        });
        renderPogs();
        statusMessage.textContent = `Emp #${activeEmployeeId} · Shared POGs (${pogsData.length})`;
      },
      (error) => {
        statusMessage.textContent =
          "Could not connect to Firebase. Check connection.";
        console.error(error);
      },
    );
  }

  // Lock Screen Events
  appLockForm.addEventListener("submit", (e) => {
    e.preventDefault();
    unlockWithEmployeeId(appAccessCodeInput.value, true);
  });

  lockAppButton.addEventListener("click", () => {
    try {
      localStorage.removeItem(EMPLOYEE_STORAGE_KEY);
    } catch (_) {}
    appAccessCodeInput.value = "";
    showLockScreen();
  });

  // Add POG Form Events
  toggleAddPogButton.addEventListener("click", () => {
    setAddFormOpen(addPogForm.hidden);
  });

  cancelAddPogButton.addEventListener("click", () => {
    setAddFormOpen(false);
  });

  newPogNumberInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      newPogNameInput.focus();
    }
  });

  addPogForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    if (!(await isAuthorizedId(activeEmployeeId))) {
      showLockScreen("Session expired. Enter a valid Employee ID.");
      return;
    }

    const pogNumber = text(newPogNumberInput.value);
    const pogName = text(newPogNameInput.value);
    const lastUpdated = text(newPogDateInput.value) || null;
    const docId = toDocId(pogNumber);

    if (!pogNumber || !pogName || !docId) {
      if (!pogNumber) {
        newPogNumberInput.focus();
      } else {
        newPogNameInput.focus();
      }
      return;
    }

    try {
      submitAddPogButton.disabled = true;
      submitAddPogButton.textContent = "Saving...";

      await getSharedPlanogramsCollection().doc(docId).set(
        {
          pogNumber,
          pogName,
          lastUpdated,
          updatedBy: activeEmployeeId,
        },
        { merge: true },
      );

      statusMessage.textContent = `Saved POG ${pogNumber} (${pogName}) — ready for next`;
      resetForNextPog();
    } catch (err) {
      window.alert("Failed to save POG to Firebase: " + err.message);
    } finally {
      submitAddPogButton.disabled = false;
      submitAddPogButton.textContent = "Save POG";
    }
  });

  // Event Listeners for Search & Sort
  pogSearch.addEventListener("input", (e) => {
    searchQuery = e.target.value;
    renderPogs();
  });

  pogSort.addEventListener("change", (e) => {
    sortMode = e.target.value;
    renderPogs();
  });

  // Initial Check: Auto-unlock if an authorized Employee ID was previously saved on this device
  let savedEmpId = "";
  try {
    savedEmpId = text(localStorage.getItem(EMPLOYEE_STORAGE_KEY));
  } catch (_) {}

  if (savedEmpId) {
    unlockWithEmployeeId(savedEmpId, false);
  } else {
    showLockScreen();
  }
})();
