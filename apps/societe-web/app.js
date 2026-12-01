"use strict";
const $ = id => document.getElementById(id);
const labels = {en_cours: "En cours", termine: "Terminé", arrete: "Arrêté"};
let catalogue, seats = [], selected = "", version = 0, offset = 0, timer;
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
async function api(path, options) {
  const response = await fetch("/api/" + path, options);
  const data = await response.json();
  if (!response.ok) throw Error(data.erreur || "Requête impossible.");
  return data;
}
function report(error) { $("notice").textContent = error.message; }
function defaultSeat(role) { return {role_id: role.id, ...role.defaut}; }
function modelLabel(s) { return s.fournisseur + " · " + s.modele.split("/").pop(); }
function drawSeats() {
  $("seats").replaceChildren();
  seats.forEach((s, i) => {
    const role = catalogue.roles.find(r => r.id === s.role_id);
    const card = el("div", null, "seat");
    const dot = el("i", null, "dot");
    dot.style.background = role.couleur;
    const box = el("div"), names = el("select", null, "name");
    names.ariaLabel = "Personnage du siège " + (i + 1);
    catalogue.roles.forEach(r => names.add(new Option(r.nom, r.id, false, r.id === role.id)));
    names.onchange = () => {
      seats[i] = defaultSeat(catalogue.roles.find(r => r.id === names.value));
      drawSeats();
      $("seats").children[i].querySelector("select").focus();
    };
    const models = el("select", null, "model-select");
    models.ariaLabel = "Modèle de " + role.nom;
    for (const provider of new Set(catalogue.modeles.map(m => m.fournisseur))) {
      const group = el("optgroup");
      group.label = provider;
      catalogue.modeles.filter(m => m.fournisseur === provider).forEach(m => {
        const option = new Option(m.modele.split("/").pop() + " · " + m.latence, m.modele,
                                  false, s.modele === m.modele);
        option.title = m.note;
        group.append(option);
      });
      models.append(group);
    }
    const caption = el("p", modelLabel(s), "model");
    models.onchange = () => {
      const m = catalogue.modeles.find(item => item.modele === models.value);
      Object.assign(s, {modele: m.modele, fournisseur: m.fournisseur});
      caption.textContent = modelLabel(s);
    };
    box.append(names, el("p", role.role, "role"), caption, models);
    card.append(dot, box);
    $("seats").append(card);
  });
  $("count").value = seats.length;
  $("minus").disabled = seats.length <= 2;
  $("plus").disabled = seats.length >= 6;
}
function parts(text) {
  const cleaned = text.replace(/\*\*/g, "").trim();
  const markers = [...cleaned.matchAll(/\b(R[ÉE]PONSE|ACCORD|FRICTION|ACTION)\s*:/gi)];
  return markers.length ? markers.map((m, i) => [m[1].toUpperCase(),
    cleaned.slice(m.index + m[0].length, markers[i + 1]?.index).trim()]) : [["", cleaned]];
}
function relative(date) {
  const mins = Math.max(0, Math.floor((Date.now() - Date.parse(date)) / 60000));
  if (mins < 1) return "À l’instant";
  if (mins < 60) return "Il y a " + mins + " min";
  if (mins < 1440) return "Il y a " + Math.floor(mins / 60) + " h";
  return new Date(date).toLocaleDateString("fr-FR");
}
let historyRequest = 0;
async function historyList() {
  const ticket = ++historyRequest, list = await api("debats");
  if (ticket !== historyRequest) return;
  $("total").value = list.length;
  $("history").replaceChildren();
  if (!list.length) $("history").append(el("p", "Les débats de votre table apparaîtront ici.", "hint"));
  list.forEach(d => {
    const button = el("button", null, "entry");
    button.setAttribute("aria-current", String(selected === d.id));
    button.append(el("strong", d.sujet), el("small", relative(d.debut) + " · " +
      d.nb_repliques + " réplique" + (d.nb_repliques > 1 ? "s" : "") + " · " + labels[d.statut]));
    if (d.conclusion) {
      const lines = parts(d.conclusion);
      button.append(el("p", (lines.find(([k]) => /^R[ÉE]PONSE$/.test(k)) || lines[0])[1]));
    }
    button.onclick = () => openDebate(d.id).catch(report);
    $("history").append(button);
  });
}
function update(d) {
  $("status").textContent = labels[d.statut];
  $("stop").hidden = d.statut !== "en_cours";
  $("tension").value = d.tension;
  $("level").textContent = d.tension + " %";
  $("notice").textContent = d.erreur || (!offset && !d.repliques.length && d.statut === "en_cours"
    ? "La table prépare sa première réplique…" : "");
  for (const r of d.repliques) {
    const role = catalogue.roles.find(x => x.id === r.role_id);
    const bubble = el("article", null, "bubble"), by = el("div", null, "by");
    const dot = el("i", null, "dot");
    dot.style.background = role.couleur;
    by.append(dot, el("strong", r.q), el("span", role.role, "role"), el("small", modelLabel(r), "model"));
    bubble.append(by, el("p", r.t));
    $("thread").append(bubble);
  }
  offset += d.repliques.length;
  if (d.repliques.length) $("thread").scrollTop = $("thread").scrollHeight;
  $("summary").hidden = !d.conclusion;
  if (d.conclusion) {
    $("summary").replaceChildren(el("h2", "Conclusion"));
    for (const [label, value] of parts(d.conclusion)) {
      const p = el("p");
      p.append(el("b", label), document.createTextNode(value));
      $("summary").append(p);
    }
  }
  if (!offset && d.statut !== "en_cours" && !d.erreur) $("notice").textContent = "Aucune réplique enregistrée.";
}
function schedule(v) {
  timer = setTimeout(async () => {
    try {
      const d = await api("debats/" + selected + "/flux?depuis=" + offset);
      if (v !== version) return;
      update(d);
      if (d.statut === "en_cours") schedule(v);
      else await historyList();
    } catch (error) {
      if (v === version) { report(error); schedule(v); }
    }
  }, 1000);
}
async function openDebate(id) {
  const v = ++version;
  clearTimeout(timer);
  const d = await api("debats/" + id);
  if (v !== version) return;
  selected = id;
  offset = 0;
  $("thread").replaceChildren();
  $("title").textContent = d.sujet;
  update(d);
  if (d.statut === "en_cours") schedule(v);
  await historyList();
}
$("topic").oninput = () => {
  if (!selected) $("title").textContent = $("topic").value.trim() || "Votre sujet de débat";
};
$("minus").onclick = () => { seats.pop(); drawSeats(); };
$("plus").onclick = () => {
  seats.push(defaultSeat(catalogue.roles.find(r => !seats.some(s => s.role_id === r.id))));
  drawSeats();
};
$("form").onsubmit = async event => {
  event.preventDefault();
  if (!catalogue) return;
  $("launch").disabled = true;
  try {
    const d = await api("debats", {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({sujet: $("topic").value, sieges: seats})});
    await openDebate(d.id);
  } catch (error) { report(error); }
  finally { $("launch").disabled = false; }
};
$("stop").onclick = async () => {
  const id = selected;
  $("stop").disabled = true;
  try {
    await api("debats/" + id + "/stop", {method: "POST"});
    if (id === selected) await openDebate(id);
  } catch (error) { report(error); }
  finally { $("stop").disabled = false; }
};
async function init() {
  catalogue = await api("catalogue");
  seats = catalogue.roles.slice(0, 4).map(defaultSeat);
  drawSeats();
  catalogue.sujets.forEach(s => {
    const chip = el("button", s.texte);
    chip.type = "button";
    chip.onclick = () => { $("topic").value = s.texte; $("topic").oninput(); };
    $("chips").append(chip);
  });
  await historyList();
}
init().catch(report);
