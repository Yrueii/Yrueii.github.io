// #################################################################################################################
// renderTextWithTokens takes a string with tokens in the form {type:name:extra} and renders it into the given element, replacing tokens with the output of their respective resolvers. It also includes detailed error handling and logging for debugging issues with token resolution.

function renderTextWithTokens(el, text, sectionData, _debugPath) {
  const frag = document.createDocumentFragment();
  const regex = /(?<!\\)\{(\w+)(?::([^:}]+)(?::([^}]+))?)?\}/g;
  const rawregex = /(?<!\\)\{raw:([^}]+)\}/g;

  let last = 0;
  let m;

  while ((m = regex.exec(text))) {
    frag.append(text.slice(last, m.index).replace(/\\([{}])/g, '$1'));
    let [fullMatch, type, name, extra] = m;
    if (type === 'raw') {
      const rawMatch = rawregex.exec(fullMatch);
      if (rawMatch) {
        fullMatch = rawMatch[0];
        name = rawMatch[1];
        type = 'raw';
      };
    }
    const tokenPos = m.index;

    // ── Resolve ────────────────────────────────────────────────────────────
    const resolver = tokenResolvers[type];
    if (!resolver) {
      console.error(
        `[i18n] Unknown token type "${type}"\n` +
        `  key   : ${_debugPath ?? '(unknown)'}\n` +
        `  token : ${fullMatch}\n` +
        `  offset: char ${tokenPos} in value\n` +
        `  value : ${text}`
      );
      frag.append(fullMatch); // render raw so page doesn't silently break
      last = regex.lastIndex;
      continue;
    }

    let resolved;
    try {
      resolved = resolver(
        ...(name  ? [name]        : []),
        ...(sectionData ? [sectionData] : []),
        ...(extra ? [extra]       : [])
      );
      if (resolved && resolved.delete) {
        const depth = resolved.depth || 0;
        let top = el;
        for (let i = 0; i < depth; i++) {
          top = top.parentElement;
        }
        if (resolved.sibling) {
          const split = resolved.sibling.split(' ');
          const dist = parseInt(split[0], 10) || 0;
          const mode = split[1] || '';
          let siblingEl = top;
          let siblingList = [];
          for (let i = 0; i < Math.abs(dist); i++) {
            siblingEl = dist > 0 ? siblingEl.nextElementSibling : siblingEl.previousElementSibling;
            if (!siblingEl){
              break;
            }
            siblingList.push(siblingEl);
          }
          if (siblingList.length > 0) {
            if (mode == 'cascade') {
              siblingList.forEach(sib => {
                sib.classList.add('hidden');
                console.info(`[i18n] Hidden sibling element at distance ${dist} from element at depth ${depth} for token "${fullMatch}" in key "${_debugPath ?? '(unknown)'}"`);
              });
            } else {
              siblingList[siblingList.length - 1].classList.add('hidden');
              console.info(`[i18n] Hidden sibling element at distance ${dist} from element at depth ${depth} for token "${fullMatch}" in key "${_debugPath ?? '(unknown)'}"`);
            }
          }
        }
        top.classList.add('hidden');
        console.info(`[i18n] Hidden element at depth ${depth} for token "${fullMatch}" in key "${_debugPath ?? '(unknown)'}"`);
        last = regex.lastIndex;
        continue;
      }
    } catch (err) {
      // Determine likely cause
      let hint = '';
      if (name && sectionData && !(name in sectionData)) {
        hint = `\n  hint  : key "${name}" not found in sectionData — available keys: [${Object.keys(sectionData).join(', ')}]`;
      } else if (!name && ['link','code','hl','b','span','p'].includes(type)) {
        hint = `\n  hint  : token type "${type}" requires a name argument`;
      } else if (!extra && ['link','img','video','span','p'].includes(type)) {
        hint = `\n  hint  : token type "${type}" requires an extra argument`;
      }

      console.error(
        `[i18n] Token resolver threw for type "${type}"\n` +
        `  key   : ${_debugPath ?? '(unknown)'}\n` +
        `  token : ${fullMatch}\n` +
        `  offset: char ${tokenPos} in value\n` +
        `  name  : ${name ?? '(none)'}\n` +
        `  extra : ${extra ?? '(none)'}\n` +
        `  error : ${err.message}` +
        hint
      );
      frag.append(fullMatch);
      last = regex.lastIndex;
      continue;
    }

    if (resolved instanceof Element && resolved.textContent) {
      const nested = resolved.textContent;
      const nestedRegex = /(?<!\\)\{(\w+)(?::([^:}]+)(?::([^}]+))?)?\}/;
      if (nestedRegex.test(nested)) {
        renderTextWithTokens(resolved, nested, sectionData, _debugPath);
      }
    }

    frag.append(resolved);
    last = regex.lastIndex;
  }
  frag.append(text.slice(last).replace(/\\([{}])/g, '$1'));
  el.replaceChildren(frag);
}

// ####################################################################################################
// Token resolvers take arguments (name, sectionData, extra) depending on the token type, and return either a string or a DOM element to be rendered in place of the token. If a resolver throws an error, the raw token will be rendered and an error will be logged to the console with details for debugging.

const modal = document.getElementById('imageModal');
const modalImg = document.getElementById('modalImage');
const modalVideo = document.getElementById('modalVideo');
const lazyVideoObserver = new IntersectionObserver(entries => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      const video = entry.target;
      video.src = video.dataset.src;
      video.load();
      lazyVideoObserver.unobserve(video);
    }
  });
});

const tokenResolvers = {
  link(name, sectionData, extra) {
    const el = document.createElement("a");
    el.href = `${extra}`;
    el.textContent = sectionData[name];
    const url = new URL(el.href);
    if (url.hash && url.origin === location.origin && url.pathname === location.pathname) {
      el.addEventListener('click', hashNavigateEvent);
    }
    return el;
  },
  hl(name, sectionData, extra) {
    const el = document.createElement("span");
    switch (extra) {
      case "yel":
        el.style.color = "yellow";
        break;
      case "red":
        el.style.color = "red";
        break;
      case "lig":
        el.style.color = "lightblue";
      case "aq":
        el.style.color = "aqua";
        break;
      case "bg-lg":
        el.style.backgroundColor = "lightgray";
        el.style.color = "black";
        break;
      case "bg-g":
        el.style.backgroundColor = "gray";
        el.style.color = "black";
        break;
      case "bg-g-yel":
        el.style.backgroundColor = "gray";
        el.style.color = "yellow";
        break;
      case "accent":
        el.style.color = "var(--accent)";
      default:
        console.warn(`Unknown hl color "${extra}" for key "${name}"`);
    }
    el.textContent = sectionData[name];
    return el;
  },
  code(name, sectionData, extra) {
    const el = document.createElement("code");
    if (extra) {
      el.classList.add(...extra.split(' '))
    }
    el.textContent = sectionData[name];
    return el;
  },
  br() {
    return document.createElement("br");
  },
  b(name, sectionData) {
    const el = document.createElement("b");
    el.textContent = sectionData[name];
    return el;
  },
  img(name, sectionData, extra) {
    const el = document.createElement("img");
    el.setAttribute('loading', 'lazy')
    el.src = name;
    el.classList.add(...extra.split(' '));
    el.addEventListener('click', function () {
      modal.style.display = 'flex';
      modalImg.src = this.src;
      modalVideo.style.display = 'none';
      modalImg.style.display = 'Block';
    });
    return el;
  },
  video(name, sectionData, extra) {
    const el = document.createElement("video");
    el.classList.add(...extra.split(' '), 'lazy-video');
    el.addEventListener('click', function () {
      if (this.id === 'modalVideo') return;
      modal.style.display = 'flex';
      modalVideo.src = this.src;
      modalImg.style.display = 'none';
      modalVideo.style.display = 'Block';
    });
    el.setAttribute('controls', '');
    el.setAttribute('autoplay', '');
    el.setAttribute('loop', '');
    el.setAttribute('muted', '');
    el.setAttribute('playsinline', '');
    el.setAttribute('preload', 'none');

    el.dataset.src = name;

    lazyVideoObserver.observe(el);

    return el;
  },
  p(name, sectionData, extra) {
    const el = document.createElement("p");
    el.textContent = sectionData[name];
    el.classList.add(...extra.split(' '));
    return el;
  },
  span(name, sectionData, extra) {
    const el = document.createElement("span");
    el.textContent = sectionData[name];
    el.classList.add(...extra.split(' '));
    return el;
  },
  raw(name) {
    const el = document.createElement("span");
    el.innerHTML = name;
    return el;
  },
  delete(name, sectionData, extra) {
    return {delete: true, depth: name ? parseInt(name) : 0, sibling: extra};
  }
};

function resolveKey(path, obj) {
  return path.split(".").reduce((o, k) => o?.[k], obj);
}

// ############################################################################
// Fetch YAML file and parse it, with error handling and i18n-specific logging
async function fetchYaml(url) {
  let yamlText;
  try {
    const response = await fetch(url);
    if (!response.ok) {
      console.error(`[i18n] Failed to fetch "${url}": HTTP ${response.status}`);
      return;
    }
    yamlText = await response.text();
  } catch (err) {
    console.error(`[i18n] Network error fetching "${url}": ${err.message}`);
    return;
  }

  let data;
  try {
    data = jsyaml.load(yamlText);
  } catch (err) {
    // js-yaml errors include mark.line (0-based) and mark.column
    const line = err.mark ? err.mark.line + 1 : '?';
    const col = err.mark ? err.mark.column + 1 : '?';
    console.error(
      `[i18n] YAML parse error in "${url}"\n` +
      `  line  : ${line}\n` +
      `  col   : ${col}\n` +
      `  reason: ${err.reason ?? err.message}`
    );
    throw new Error("Cannot fetch YAML file, Aborting!");
  }
  return data;
}

// Fetch the staleness report for a translation. A missing report means the
// translation is fully up to date, so 404 is not an error here.
async function fetchStaleReport(version, lang) {
  const url = `./Languages/stale/${version}/${lang}.yaml`;
  let yamlText;
  try {
    const response = await fetch(url);
    if (!response.ok) {
      if (response.status !== 404) {
        console.warn(`[i18n] Failed to fetch staleness report "${url}": HTTP ${response.status}`);
      }
      return null;
    }
    yamlText = await response.text();
  } catch (err) {
    console.warn(`[i18n] Network error fetching staleness report "${url}": ${err.message}`);
    return null;
  }

  try {
    return jsyaml.load(yamlText);
  } catch (err) {
    console.warn(
      `[i18n] YAML parse error in staleness report "${url}": ${err.reason ?? err.message}`
    );
    return null;
  }
}

// Apply a staleness report to the loaded translation: outdated and missing
// keys fall back to their current English value, and keys removed from
// English are dropped from the translation.
function applyStaleReport(data, report) {
  const walkTo = (key, create) => {
    const parts = key.split(".");
    let target = data;
    for (let i = 0; i < parts.length - 1; i++) {
      if (typeof target !== "object" || target === null) return null;
      if (typeof target[parts[i]] !== "object" || target[parts[i]] === null) {
        if (!create) return null;
        target[parts[i]] = {}; // fall back for keys the translation lacks entirely
      }
      target = target[parts[i]];
    }
    if (typeof target !== "object" || target === null) return null;
    return { target, leaf: parts[parts.length - 1] };
  };

  let fallbacks = 0;
  let dropped = 0;

  if (Array.isArray(report?.stale)) {
    for (const entry of report.stale) {
      if (!entry || typeof entry.key !== "string") continue;
      const found = walkTo(entry.key, true);
      if (!found) {
        console.warn(`[i18n] Cannot apply fallback for "${entry.key}"`);
        continue;
      }
      found.target[found.leaf] = entry.english ?? null;
      fallbacks++;
    }
  }

  if (Array.isArray(report?.removed)) {
    for (const key of report.removed) {
      if (typeof key !== "string") continue;
      const found = walkTo(key, false);
      if (!found || !(found.leaf in found.target)) continue;
      delete found.target[found.leaf];
      dropped++;
    }
  }

  return { fallbacks, dropped };
}

// ###########################################################################################################
async function loadLang(version, lang) {
  const copyBtnImg = `<img src="image/assets/link2.svg" alt="Copy link">`
  const copyBtnImgCheck = `<img src="image/assets/check-mark.svg" alt="Link copied">`

  document.querySelectorAll('.lang-item').forEach(el => el.classList.remove('lang-active'));
  document.getElementById(`${version}_${lang}`).classList.add("lang-active")
  // document.getElementById(`${version}_${lang}`).classList.add("lang_active")
  document.body.classList.add("skeleton");
  document.querySelectorAll("[data-i18n]").forEach(el => {
    el.textContent = ""; // clear text to prevent showing wrong language during loading
  });
  document.getElementById('sidebar').querySelector('ul').replaceChildren(); // clear table of contents
  document.querySelectorAll(".hidden").forEach(el => el.classList.remove("hidden")); // unhide any elements hidden by delete tokens

  const url = `./Languages/${version}/${lang}.yaml`;
  const data = await fetchYaml(url).catch(err => {
    console.error(err.message); // Language not found
    throw err;
  });;

  // Outdated keys fall back to the current English value, as listed by the
  // staleness report generated by .github/scripts/i18n_hash.py
  if (lang !== "en") {
    const staleReport = await fetchStaleReport(version, lang);
    const { fallbacks, dropped } = applyStaleReport(data, staleReport);
    if (fallbacks > 0) {
      console.info(`[i18n] ${fallbacks} outdated key(s) in "${lang}.yaml" fell back to English`);
    }
    if (dropped > 0) {
      console.info(`[i18n] ${dropped} key(s) in "${lang}.yaml" removed from English`);
    }
  }

  window.i18n = data;

  let tokenErrors = 0;
  document.querySelectorAll("[data-i18n]").forEach(el => {
    
    const path = el.dataset.i18n;
    const sectionKey = path.split(".").slice(0, -1).reduce((o, k) => o?.[k], i18n);
    const value = resolveKey(path, i18n);

    if (value === undefined || value === null) {
      console.warn(`[i18n] Missing key "${path}" in "${lang}.yaml"`);
      // el.classList.add('hidden');
      tokenErrors++;
      return;
    }

    if (typeof value !== "string") {
      console.warn(
        `[i18n] Key "${path}" resolved to ${typeof value} instead of string — skipping`
      );
      return;
    }

    renderTextWithTokens(el, value, sectionKey, path);
  });

  if (tokenErrors > 0) {
    console.warn(`[i18n] ${tokenErrors} missing key(s) in "${lang}.yaml"`);
  }

  document.body.classList.remove("skeleton");

  // Load table of contents from i18n data and add copy link buttons to each entry
  const copyBtn = document.createElement('button');
  copyBtn.className = 'copy-link-btn';
  copyBtn.title = 'Copy link';
  copyBtn.innerHTML = copyBtnImg;
  copyBtn.style.marginLeft = '6px';
  copyBtn.style.cursor = 'pointer';

  const tableOfContents = document.getElementById('sidebar').querySelector('ul');
  const tableOfContentsObj = data['table_of_contents']['list'];

  for (const [key, entry] of Object.entries(tableOfContentsObj)) {
    if (entry.title === "{delete}") {
      continue;
    }
    const link = document.createElement('a');
    const li = document.createElement('li');
    link.href = `#${key}`;
    link.textContent = entry.title;
    link.classList.add('sidebar-link');
    li.appendChild(link);
    li.appendChild(copyBtn.cloneNode(true));
    if (entry.class) {
      li.classList.add(entry.class);
    }
    tableOfContents.appendChild(li);
  }

  // For highlightCurrentSection()
  tocLinks = document.querySelectorAll('#sidebar a');

  // Load environment, blocks, items, liquids, and units tables from static
  mappingTable = {
    "environment-table": "environment",
    "block-table": "blocks",
    "item-table": "items",
    "liquid-table": "liquids",
    "unit-table": "units",
    "id-block-table": "blocks",
    "id-unit-table": "units",
    "id-item-table": "items",
    "id-liquid-table": "liquids",
  }

  for (const [tableId, name] of Object.entries(mappingTable)) {
    tableElement = document.getElementById(tableId);
    if (tableElement){
      tableElement.replaceChildren(); // clear existing content
      const url = `./Languages/${version}/static/${name}.yaml`;
      const data = await fetchYaml(url).catch(err => {
        console.error(err.message); // Language not found
        throw err;
      });;
      let isId = false;
      if (tableId.split('-')[0] == 'id') {
        isId = true;
      }
      const envData = data[name];
      for (const [key, value] of Object.entries(envData)) {
        if (isId) {
          const keyCell = document.createElement('div');
          keyCell.textContent = `${key}`;
          tableElement.appendChild(keyCell);
        }
        const valueCell = document.createElement('div');
        valueCell.textContent = value;
        tableElement.appendChild(valueCell);
      }
    };
  }

  // Add copy link buttons to each section title
  const sections = document.querySelectorAll('section')
  sections.forEach(section => {
    const titleEl = section.querySelector(':scope [data-i18n*="title"]');
    if (!titleEl) {
      console.warn(`Section with ID "${section.id}" has no title element`);
      return;
    }

    const linkBtn = document.createElement('button')
    linkBtn.innerHTML = copyBtnImg
    linkBtn.title = "Copy link"
    linkBtn.classList.add("copy-link-btn-page")
    linkBtn.style.cursor = 'pointer';
    linkBtn.dataset.url = `#${section.id}`
    titleEl.append(linkBtn)
  });

  const main = document.querySelector('main');

  // Add event listener to the main element to handle copy link button clicks
  main.addEventListener('click', handleCopyClick);
  function handleCopyClick(e) {
    const btn = e.target.closest('.copy-link-btn-page');
    if (!btn) return;

    const url = `${location.origin}${location.pathname}${btn.dataset.url}`;
    navigator.clipboard.writeText(url).then(() => {
      btn.innerHTML = copyBtnImgCheck;
      setTimeout(() => btn.innerHTML = copyBtnImg, 1200);
    });
  }

  // Add event listener to toggle the visibility of the copy link button on touch devices
  if (window.matchMedia('(hover: none)').matches) {
    sections.forEach(section => {
      section.addEventListener('click', (e) => {
        // only toggle if the tap wasn't on the button itself
        if (!e.target.closest('.copy-link-btn-page')) {
          section.classList.toggle('show-link-btn');
        }
      });
    });
  }
}

// ###########################################################################################################
// Load contributors from contributors.json and render them into the Contributors section
function loadContributors() {
  fetch('./contributors.json')
  .then(res => res.json())
  .then(data => {
    const list = document.getElementById('contributors-list');
    const frag = document.createDocumentFragment();
    data.contributors.forEach(c => {
      const li = document.createElement('li');
      li.textContent = c.contribution ? `${c.name} — ${c.contribution}` : c.name;
      frag.appendChild(li);
    });
    list.replaceChildren(frag);
  })
  .catch(err => console.error('Failed to load contributors:', err));
}

function parseTranspilerDataJSON() {
  fetch('./transpiler-datas.json')
  .then(res => res.json())
  .then(datas => {
    const sorted = datas.repos
      .map(d => ({
        html_url: d.html_url,
        name: d.short_name,
        description: d.description,
        owner: d.owner,
        updated_at: d.updated_at,
        stars: d.stargazers_count,
      }))
      .sort((a, b) => b.stars - a.stars);

    const html = sorted.map(d => `
        <li style="font-size: larger;"><a href="${d.html_url}"><b class="link">${d.name}</b></a> :</li>
        ${d.description}
        <ul>
            <li>Repo Owner : ${d.owner}</li>
            <li>Last Updated : ${d.updated_at.replace('T', ' ').replace(/Z$/, '')}</li>
            <li>Stars : ${d.stars}</li>
        </ul>
        <br>`
    ).join('\n');

    const date = new Date(datas.date_updated + ' UTC');
    const formatted = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    document.getElementById('transpilers-data-update-date').innerHTML = `List of compiler: (Last updated: ${formatted})`;
    document.getElementById('transpilers-data').innerHTML = html;
  })
  .catch(err => console.error('fetch error:', err));
}

// document.getElementById('hamburger-menu').addEventListener('click', function() {
//     var sidebar = document.getElementById('sidebar');
//     var content = document.querySelector('.main-content');
    
//     if (sidebar.classList.contains('open')) {
//         sidebar.classList.remove('open');
//         content.classList.remove('open');
//     } else {
//         sidebar.classList.add('open');
//         content.classList.add('open');
//     }
    
// }); 

// document.getElementById('hamburger-menu-right').addEventListener('click', function() {
//   var sidebar = document.getElementById('sidebar-right');
//   var hamburgermenu = document.getElementById('hamburger-menu-right')
//   if (sidebar.classList.contains('open')) {
//       sidebar.classList.remove('open');
//       hamburgermenu.classList.remove('open');
//   } else {
//       sidebar.classList.add('open');
//       hamburgermenu.classList.add('open');
//   }
  
// }); 


document.querySelectorAll('.sidebar-link').forEach(function(link) {
    link.addEventListener('click', function() {
        var sidebar = document.getElementById('sidebar');
        var content = document.querySelector('.main-content');
        
        if (sidebar.classList.contains('open')) {
            sidebar.classList.remove('open');
            content.classList.remove('open');
        }
    });
});

document.querySelectorAll('img').forEach(img => {
    img.addEventListener('error', function() {
        this.style.display = 'none';

        let errorMessage = document.createElement('span');
        errorMessage.className = 'error-message';
        errorMessage.textContent = 'Image loading error, try reloading the page, if persist contact me';
        
        this.parentNode.insertBefore(errorMessage, this.nextSibling);
        errorMessage.style.display = 'block';
    });
});


let tocLinks = document.querySelectorAll('#sidebar a');
let isLoaded = false;

window.addEventListener('load', function() {
    isLoaded = true;
});

document.addEventListener('DOMContentLoaded', function() {
    parseTranspilerDataJSON();
    loadContributors();

    function highlightCurrentSection() {
      const centerX = window.innerWidth / 1.5;
      let centerY = window.innerHeight / 2;
      let elementAtCenter = document.elementFromPoint(centerX, centerY);

      let currentSection = elementAtCenter.closest('section');
      let parentSections = [];
  
      while (currentSection) {
        parentSections.push(currentSection);
        currentSection = currentSection.parentElement.closest('section');
      }

      let section = elementAtCenter.closest('section'); // Find the closest section to the element at the center
      const maxHeight = window.innerHeight - 30;
      while (section == parentSections[0] && centerY < maxHeight || !section && centerY < maxHeight) {
        centerY += 10;
        elementAtCenter = document.elementFromPoint(centerX, centerY);
        section = elementAtCenter.closest('section');
      }
      if (section != null)
        parentSections.push(section);
      

  
      tocLinks.forEach(link => link.parentElement.classList.remove('highlight'));
  
      parentSections.forEach(section => {
        const activeLink = document.querySelector(`#sidebar a[href="#${section.id}"]`);
        if (activeLink) {
          activeLink.parentElement.classList.add('highlight');
        }
      });

    }

    // Language selection dropdown
    langButton = document.querySelector('.language-selection-button');
    langButton.addEventListener('click', function(e) {
      if (e.target.classList.contains('lang-item') || e.target.classList.contains('language-selection-button')) {
        const langSelection = document.querySelector('.language-selection');
        if (langSelection.style.display === 'block') {
          langSelection.style.display = 'none';
        } else {
          langSelection.style.display = 'block';
        }
      }
    });
  
    window.addEventListener('scroll', highlightCurrentSection);
    highlightCurrentSection();

    const tableOfContent = document.getElementById('sidebar').querySelector('ul');

    tableOfContent.addEventListener('click', e => {
      const btn = e.target.closest('.copy-link-btn');

      if (btn) {
        e.stopPropagation();
        e.preventDefault();

        const link = btn.closest('li').querySelector('a');
        const url = location.origin + location.pathname + link.getAttribute('href');

        navigator.clipboard.writeText(url).then(() => {
          btn.innerHTML = copyBtnImgCheck;
          setTimeout(() => btn.innerHTML = img, 1200);
        });

        return;
      }

      const link = e.target.closest('a[href^="#"]');
      if (link) {
        hashNavigateEvent.call(link, e);
        const swidth = window.innerWidth;
        if (swidth <= 1670) {
          var sidebar = document.getElementById('sidebar-right');
          if (sidebar.classList.contains('open')) {
              sidebar.classList.remove('open');
          }
          sidebar = document.getElementById('sidebar');
          if (sidebar.classList.contains('open')) {
              sidebar.classList.remove('open');
          }
        }
      }
    });

  // Load available languages and populate the language selection dropdown
  fetch('/MlogDocs/Languages/index.json')
    .then(r => r.json())
    .then(list => {
      const langList = document.querySelector('#lang-list');
      for (const [version, langs] of Object.entries(list)) {
        const versionLi = document.createElement('div');
        versionLi.textContent = version;
        langList.appendChild(versionLi);
        for (const { lang_code, language } of langs) {
          const div = document.createElement('div');
          div.classList.add('lang-list-container')
          div.innerHTML = `<a href="#" class="indent1 lang-item" id="${version}_${lang_code}" onclick="loadLang('${version}', '${lang_code}')">${language}</a>`;
          versionLi.appendChild(div);
        }
      }
      // const div = document.createElement('div');
      // div.innerHTML = `<a href="https://github.com/Yrueii/Yrueii.github.io">Contribute a translation!</a>`;
      // langList.appendChild(div);

      // Load default language (v7 English)
      // loadLang("v7", "en").then(() => {
      loadLang("v8", "en").then(() => {
        // Optional operations needed to be done after loading
        let img = document.querySelector('img[src="image/ui1.png"]');
        let elementsToWrap = []
        for (let i = 0; i < 48; i++) {
          img = img.nextSibling;
          elementsToWrap.push(img);
        }
    
        section = document.createElement('section');
        section.id = 'vars-tab'
        elementsToWrap[0].parentNode.insertBefore(section, elementsToWrap[0]);
        elementsToWrap.forEach(el => section.appendChild(el));
      }).catch(err => {
        console.error(err.message);
      });
    });

  document.querySelector('#sidebar-pull-tab-left').addEventListener('click', function() {
      var sidebar = document.getElementById('sidebar');
      var content = document.querySelector('.main-content');
      
      if (sidebar.classList.contains('open')) {
          sidebar.classList.remove('open');
          content.classList.remove('open');
      } else {
          sidebar.classList.add('open');
          content.classList.add('open');
      }
      
  }); 

  document.querySelector('#sidebar-pull-tab-right').addEventListener('click', function() {
    var sidebar = document.getElementById('sidebar-right');
    // var hamburgermenu = document.getElementById('hamburger-menu-right')
    if (sidebar.classList.contains('open')) {
        sidebar.classList.remove('open');
        // hamburgermenu.classList.remove('open');
    } else {
        sidebar.classList.add('open');
        // hamburgermenu.classList.add('open');
    }
    
  }); 

  const selfVideos = document.querySelector('#self-promotion').querySelectorAll("video")

  selfVideos.forEach(video => lazyVideoObserver.observe(video));

  if (document.location.hash) {
    const target = document.querySelector(document.location.hash);
    if (target) {
      navigateGlow(target);
    }
  };
});
  
function hashNavigateEvent(event) {
  event.preventDefault();

  const href = this.getAttribute("href");
  const target = document.querySelector(href);
  if (!target) return;

  history.pushState(null, "", href);
  navigateGlow(target);
}

function navigateGlow(target) {

  const scroll = (behavior = isLoaded ? "smooth" : "auto") => {
    const targetTop = target.getBoundingClientRect().top + window.scrollY;

    // Calculate the scroll position so it scrolls to the center of the target element if it's smaller than the viewport, or to the top if it's larger.
    const scrollToPosition =
      target.offsetHeight > window.innerHeight
        ? targetTop - 20 : targetTop - window.innerHeight / 2 + target.offsetHeight / 2;

    window.scrollTo({
      top: scrollToPosition,
      behavior: behavior,
    });
  };

  scroll(); // immediately
  
  // Fixes the issue where the target element is not reached due to assets lazy loading changing the layout during smooth scrolling
  let firstResize = true;
  const resizeObserver = new ResizeObserver(() => {
    // negate first call, since we still want smooth scroll, and only auto scroll if the page changes size
    if (firstResize) {
      firstResize = false;
      return;
    }
    scroll("auto");
  });

  resizeObserver.observe(document.querySelector("main"));

  let stableTimeout = null;
  const observer = new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting) {
      if (stableTimeout === null) {
        stableTimeout = setTimeout(() => {
          resizeObserver.disconnect();
          applyGlow(target);
          observer.disconnect();
          window.removeEventListener("wheel", abort);
        }, 500);
      }
    } else {
      clearTimeout(stableTimeout);
      stableTimeout = null;
    }
  });

  const abort = () => {
    resizeObserver.disconnect();
    clearTimeout(stableTimeout);

    window.scrollTo(0, window.scrollY);

    observer.disconnect();
    window.removeEventListener("wheel", abort);
  };

  window.addEventListener("wheel", abort);
  observer.observe(target);
}

function applyGlow(section) {
  const rect = section.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  
  const marginLeft = -rect.left + 10; // Add a small offset to the left
  const marginRight = -(viewportWidth - (rect.right)) + 10; // Add a small offset to the right
  
  section.classList.remove('glow-section');
  void section.offsetWidth;
  section.style.setProperty('--margin-left', `${marginLeft}px`);
  section.style.setProperty('--margin-right', `${marginRight}px`);
  section.classList.add('glow-section');
}

// Get the modal
// const modal = document.getElementById('imageModal');

// Get the image and insert it inside the modal

// Get the <span> element that closes the modal
const span = document.getElementsByClassName('close')[0];

// Add click event to all images
document.querySelectorAll('img').forEach(img => {
  if (!img.dataset.listenerExclude) {
    img.addEventListener('click', function() {
      modal.style.display = 'flex';
      modalImg.src = this.src;
      modalVideo.style.display = 'none';
      modalImg.style.display = 'Block';
    });
  }
});

// Add click event to all videos
document.querySelectorAll('video').forEach(video => {
  video.addEventListener('click', function() {
    if (this.id === 'modalVideo') return; // Prevent re-opening the modal when clicking on the modal video itself
    modal.style.display = 'flex';
    modalVideo.src = this.src;
    modalImg.style.display = 'none';
    modalVideo.style.display = 'Block';
  });
});

// When the user clicks on <span> (x), close the modal
span.onclick = function() {
  modal.style.display = 'none';
}

// Add zoom functionality
modalImg.addEventListener('click', function() {
  this.classList.toggle('zoom');
});

// modalVideo.addEventListener('click', function() {
//   this.classList.toggle('zoom');
// });

modal.addEventListener('click', function(event) {
  if (event.target === modal) {
    modal.style.display = 'none';
  }
});

document.querySelectorAll('.toadd').forEach((toadd, index) => {
  toadd.append(index+1)
})