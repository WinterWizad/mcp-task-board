const feed = document.getElementById("feed");
const authorInput = document.getElementById("author-input");
const textEl = document.getElementById("compose-text");
const catSel = document.getElementById("category-select");
const postBtn = document.getElementById("post-btn");
const swatchesEl = document.getElementById("swatches");
const fileInput = document.getElementById("file-input");
const imgPreview = document.getElementById("img-preview");
const previewImg = document.getElementById("preview-img");
const clearImgBtn = document.getElementById("clear-img");

let BACKGROUNDS = [null];
let activeCategory = "";
let selectedBg = 0;
let knownVersion = null;
let lastNotes = null;
let lastJson = "";

authorInput.value = localStorage.getItem("bb-author") || "";

// ---------- meta (backgrounds) ----------

async function loadMeta() {
  const res = await fetch("/api/meta");
  const data = await res.json();
  BACKGROUNDS = data.backgrounds;
  swatchesEl.innerHTML = "";
  BACKGROUNDS.forEach((bg, i) => {
    const s = document.createElement("div");
    s.className = "swatch" + (i === selectedBg ? " active" : "");
    if (bg) s.style.background = bg;
    s.title = i === 0 ? "Plain card" : `Background ${i}`;
    s.onclick = () => selectBg(i);
    swatchesEl.appendChild(s);
  });
}

function selectBg(i) {
  selectedBg = i;
  document
    .querySelectorAll(".swatch")
    .forEach((s, j) => s.classList.toggle("active", i === j));
  const bg = BACKGROUNDS[i];
  textEl.classList.toggle("has-bg", !!bg);
  textEl.style.background = bg || "";
}

let selectedFile = null;

function setPreview(file) {
  selectedFile = file;
  imgPreview.style.display = file ? "block" : "none";
  if (file) previewImg.src = URL.createObjectURL(file);
  updatePostBtn();
}

fileInput.onchange = () => setPreview(fileInput.files[0] || null);
clearImgBtn.onclick = () => {
  fileInput.value = "";
  setPreview(null);
};

async function uploadImage(file) {
  const res = await fetch("/api/upload", {
    method: "POST",
    headers: { "Content-Type": file.type },
    body: file,
  });
  const data = await res.json();
  return data.url;
}

postBtn.onclick = async () => {
  const text = textEl.value.trim();
  const author = authorInput.value.trim() || "anonymous";
  if (!text && !selectedFile) return;
  localStorage.setItem("bb-author", author);

  let imageUrl = null;
  try {
    if (selectedFile) imageUrl = await uploadImage(selectedFile);
  } catch {
    /* fall through, post without image */
  }

  await fetch("/api/notes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      author,
      text,
      category: catSel.value,
      bg: selectedBg,
      image: imageUrl,
    }),
  });
  textEl.value = "";
  fileInput.value = "";
  setPreview(null);
  refresh();
};

textEl.addEventListener("input", updatePostBtn);

function updatePostBtn() {
  postBtn.disabled = !textEl.value.trim() && !selectedFile;
}
updatePostBtn();

// ---------- filters ----------

document.querySelectorAll(".chip").forEach((chip) => {
  chip.onclick = () => {
    document
      .querySelectorAll(".chip")
      .forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    activeCategory = chip.dataset.cat;
    refresh();
  };
});

// ---------- feed rendering ----------

function avatarColor(name) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h}, 65%, 45%)`;
}

function timeAgo(iso) {
  const s = Math.floor((Date.now() - new Date(iso)) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  return `${d}d`;
}

function render(notes) {
  feed.innerHTML = "";
  if (notes.length === 0) {
    const div = document.createElement("div");
    div.className = "empty";
    div.textContent = "No notes here yet.";
    feed.appendChild(div);
    return;
  }

  for (const n of notes) {
    const card = document.createElement("div");
    card.className = "card fade-in";

    const head = document.createElement("div");
    head.className = "note-head";

    const av = document.createElement("div");
    av.className = "avatar";
    av.style.background = avatarColor(n.author);
    av.textContent = n.author.charAt(0).toUpperCase();

    const meta = document.createElement("div");
    meta.className = "meta";
    const who = document.createElement("div");
    who.className = "author";
    who.textContent = n.author;
    const sub = document.createElement("div");
    sub.className = "sub";
    sub.innerHTML = `<span class="badge ${n.category}">${n.category}</span>${timeAgo(
      n.createdAt
    )} ago &middot; ${new Date(n.createdAt).toLocaleDateString()}`;
    sub.title = new Date(n.createdAt).toLocaleString();
    meta.append(who, sub);

    const del = document.createElement("button");
    del.className = "del-btn";
    del.textContent = "\u2715";
    del.title = "Delete";
    del.onclick = async () => {
      await fetch(`/api/notes/${n.id}`, { method: "DELETE" });
      refresh();
    };

    head.append(av, meta, del);

    const body = document.createElement("div");
    const bgCss = BACKGROUNDS[n.bg] && BACKGROUNDS[n.bg];
    if (bgCss) {
      body.className = "note-body fancy";
      body.style.background = bgCss;
    } else {
      body.className = "note-body";
      if (!n.text) body.style.display = "none";
    }
    body.textContent = n.text;

    card.append(head, body);

    if (n.image) {
      const img = document.createElement("img");
      img.className = "note-img";
      img.src = n.image;
      img.alt = "note image";
      img.loading = "lazy";
      img.onerror = () => {
        const a = document.createElement("a");
        a.href = n.image;
        a.textContent = "[ image failed to load - click to open ]";
        a.style.cssText =
          "display:block;margin:4px 16px 14px;font-size:.85rem;color:#65676b;";
        a.target = "_blank";
        img.replaceWith(a);
      };
      card.appendChild(img);
    }

    // like button
    const actions = document.createElement("div");
    actions.className = "note-actions";
    const likeBtn = document.createElement("button");
    likeBtn.className = "like-btn";
    const likedIds = JSON.parse(localStorage.getItem("bb-likes") || "[]");
    const isLiked = likedIds.includes(n.id);
    likeBtn.innerHTML = `<span class="heart">${isLiked ? "\u2665" : "\u2661"}</span> ${n.likes || 0}`;
    if (isLiked) likeBtn.classList.add("liked");
    likeBtn.onclick = async () => {
      const already = likedIds.includes(n.id);
      const method = already ? "DELETE" : "POST";
      try {
        const res = await fetch(`/api/notes/${n.id}/like`, { method });
        const data = await res.json();
        if (already) likedIds.splice(likedIds.indexOf(n.id), 1);
        else likedIds.push(n.id);
        localStorage.setItem("bb-likes", JSON.stringify(likedIds));
        likeBtn.classList.toggle("liked", !already);
        likeBtn.innerHTML = `<span class="heart">${!already ? "\u2665" : "\u2661"}</span> ${data.likes ?? ""}`;
      } catch {}
    };
    actions.appendChild(likeBtn);
    card.appendChild(actions);

    feed.appendChild(card);
  }
}

async function refresh() {
  try {
    const q = activeCategory ? `?category=${activeCategory}` : "";
    const res = await fetch(`/api/notes${q}`);
    const data = await res.json();
    knownVersion = data.v;
    const json = JSON.stringify(data.notes || []);
    if (json === lastJson) return; // nothing changed, skip re-render
    lastJson = json;
    lastNotes = data.notes || [];
    render(lastNotes);
  } catch {
    /* server offline */
  }
}

// Cheap poll: ask only for the version string; full fetch only when it changed
async function poll() {
  try {
    const res = await fetch("/api/notes/version");
    const { v } = await res.json();
    if (v !== knownVersion) refresh();
  } catch {
    /* server offline */
  }
}

loadMeta().then(refresh);
setInterval(poll, 2000);
// Re-render cached notes occasionally so relative timestamps stay fresh
setInterval(() => lastNotes && render(lastNotes), 30000);
