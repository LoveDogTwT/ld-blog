(() => {
	const $ = (selector) => document.querySelector(selector);
	const $$ = (selector) => Array.from(document.querySelectorAll(selector));
	const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
	const DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ][0-9:.+-]+Z?)?$/;
	const INTERNAL_KEYS = new Set([
		"prevTitle",
		"prevSlug",
		"nextTitle",
		"nextSlug",
		"_publishedDateOnly",
		"_updatedDateOnly",
	]);

	const state = {
		token: "",
		session: null,
		posts: [],
		current: null,
		dirty: false,
		filter: "all",
		search: "",
		busy: false,
		publishStatus: null,
		travel: [],
		travelDirty: false,
		toastTimer: null,
		previewTimer: null,
	};

	const els = {};

	function cacheEls() {
		for (const id of [
			"newPostBtn",
			"emptyNewBtn",
			"searchInput",
			"filterTabs",
			"postList",
			"postCount",
			"openTravelBtn",
			"openPublishBtn",
			"blogLink",
			"emptyState",
			"editorView",
			"publishView",
			"travelView",
			"backBtn",
			"reloadPostBtn",
			"saveState",
			"saveStateText",
			"previewLink",
			"trashBtn",
			"saveBtn",
			"titleInput",
			"slugPill",
			"editorDate",
			"editorStatus",
			"slugInput",
			"publishedInput",
			"updatedInput",
			"categoryInput",
			"tagsInput",
			"descriptionInput",
			"imageInput",
			"coverPreview",
			"coverUploadBtn",
			"coverClearBtn",
			"coverFileInput",
			"langInput",
			"priorityInput",
			"draftInput",
			"pinnedInput",
			"commentInput",
			"authorInput",
			"sourceLinkInput",
			"licenseNameInput",
			"licenseUrlInput",
			"aliasInput",
			"permalinkInput",
			"encryptedInput",
			"hideHomeContentInput",
			"passwordInput",
			"passwordHintInput",
			"workspace",
			"editorToolbar",
			"wordCount",
			"bodyInput",
			"preview",
			"mobilePreviewBtn",
			"mobileEditTab",
			"mobilePreviewTab",
			"publishBackBtn",
			"refreshStatusBtn",
			"branchPill",
			"lastCommit",
			"productionLink",
			"syncNotice",
			"contentCount",
			"contentChanges",
			"otherChangesWrap",
			"otherChanges",
			"commitMessage",
			"buildOnlyBtn",
			"publishBtn",
			"publishLog",
			"terminalStatus",
			"travelBackBtn",
			"travelState",
			"travelStateText",
			"travelReloadBtn",
			"saveTravelBtn",
			"travelEditList",
			"modalBackdrop",
			"modalTitle",
			"modalMessage",
			"modalCancel",
			"modalConfirm",
			"toast",
		]) {
			els[id] = document.getElementById(id);
		}
	}

	function escapeHtml(value) {
		return String(value ?? "")
			.replace(/&/g, "&amp;")
			.replace(/</g, "&lt;")
			.replace(/>/g, "&gt;")
			.replace(/"/g, "&quot;")
			.replace(/'/g, "&#39;");
	}

	function toast(message, isError = false) {
		clearTimeout(state.toastTimer);
		els.toast.textContent = message;
		els.toast.classList.toggle("is-error", isError);
		els.toast.classList.add("is-visible");
		state.toastTimer = setTimeout(() => {
			els.toast.classList.remove("is-visible");
		}, isError ? 4200 : 2600);
	}

	async function apiRaw(url, options = {}) {
		const headers = { ...(options.headers || {}) };
		if (state.token) headers["x-admin-token"] = state.token;
		if (options.body && !headers["Content-Type"]) {
			headers["Content-Type"] = "application/json";
		}
		let response;
		try {
			response = await fetch(url, { ...options, headers });
		} catch (error) {
			throw new Error(`无法连接本地服务：${error.message}`);
		}
		let data = {};
		try {
			data = await response.json();
		} catch {
			data = { ok: false, error: `服务返回了非 JSON 响应 (${response.status})` };
		}
		return { response, data };
	}

	async function api(url, options = {}) {
		const { response, data } = await apiRaw(url, options);
		if (!response.ok || data.ok === false) {
			throw new Error(data.error || `请求失败 (${response.status})`);
		}
		return data;
	}

	function today() {
		const now = new Date();
		const pad = (value) => String(value).padStart(2, "0");
		return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	}

	function setView(view) {
		els.emptyState.hidden = view !== "empty";
		els.editorView.hidden = view !== "editor";
		els.publishView.hidden = view !== "publish";
		els.travelView.hidden = view !== "travel";
		if (view === "editor") {
			els.editorView.scrollTop = 0;
			setTimeout(() => els.titleInput.focus(), 30);
		}
	}

	function setDirty(dirty) {
		state.dirty = dirty;
		els.saveState.classList.toggle("is-dirty", dirty);
		els.saveStateText.textContent = dirty ? "未保存" : "已保存";
	}

	async function reloadCurrentPost() {
		if (!state.current) return;
		if (state.dirty) {
			const ok = await confirmAction(
				"重新读取文章",
				"磁盘上的内容会覆盖当前未保存的修改，确定继续吗？",
				"重新读取",
			);
			if (!ok) return;
		}
		try {
			const data = await api(
				`/api/post?file=${encodeURIComponent(state.current.file)}`,
			);
			state.current = data.post;
			populateEditor(state.current);
			setDirty(false);
			toast("已从磁盘重新读取");
		} catch (error) {
			toast(error.message, true);
		}
	}

	function postStatus(post) {
		return post.draft ? "草稿" : "公开";
	}

	function renderList() {
		const query = state.search.trim().toLowerCase();
		const filtered = state.posts.filter((post) => {
			if (state.filter === "draft" && !post.draft) return false;
			if (state.filter === "published" && post.draft) return false;
			if (!query) return true;
			const haystack = [
				post.title,
				post.file,
				post.category,
				...(post.tags || []),
			]
				.join(" ")
				.toLowerCase();
			return haystack.includes(query);
		});

		els.postCount.textContent = String(state.posts.length);
		els.postList.innerHTML = "";
		if (!filtered.length) {
			const empty = document.createElement("div");
			empty.className = "post-empty";
			empty.textContent = state.posts.length
				? "没有匹配的文章"
				: "还没有文章，先新建一篇吧。";
			els.postList.appendChild(empty);
			return;
		}

		for (const post of filtered) {
			const button = document.createElement("button");
			button.type = "button";
			button.className = "post-item";
			button.dataset.file = post.file;
			if (state.current?.file === post.file) {
				button.classList.add("is-active");
			}
			button.setAttribute("aria-current", state.current?.file === post.file ? "page" : "false");

			const top = document.createElement("span");
			top.className = "post-item-top";

			const dot = document.createElement("span");
			dot.className = `status-dot ${post.draft ? "is-draft" : "is-live"}`;
			top.appendChild(dot);

			const title = document.createElement("span");
			title.className = "post-item-title";
			title.textContent = post.title || post.file;
			top.appendChild(title);

			button.appendChild(top);

			const meta = document.createElement("span");
			meta.className = "post-item-meta";
			const date = document.createElement("span");
			date.textContent = post.published || "未设日期";
			meta.appendChild(date);
			if (post.category) {
				const cat = document.createElement("span");
				cat.className = "post-item-tag";
				cat.textContent = post.category;
				meta.appendChild(cat);
			} else if (post.tags?.length) {
				const tag = document.createElement("span");
				tag.className = "post-item-tag";
				tag.textContent = `#${post.tags[0]}`;
				meta.appendChild(tag);
			}
			button.appendChild(meta);

			button.addEventListener("click", () => {
				if (state.current?.file === post.file && !state.dirty) {
					setView("editor");
					return;
				}
				selectPost(post.file);
			});
			els.postList.appendChild(button);
		}
	}

	async function loadPosts() {
		const data = await api("/api/posts");
		state.posts = data.posts || [];
		if (
			state.current &&
			!state.posts.some((post) => post.file === state.current.file)
		) {
			state.current = null;
			if (!els.editorView.hidden) setView("empty");
		}
		renderList();
	}

	function setCoverPreview(url) {
		els.coverPreview.innerHTML = "";
		if (!url) {
			const placeholder = document.createElement("span");
			placeholder.textContent = "暂无封面";
			els.coverPreview.appendChild(placeholder);
			return;
		}
		const image = document.createElement("img");
		image.alt = "封面预览";
		image.src = url;
		image.addEventListener("error", () => {
			els.coverPreview.innerHTML = "";
			const placeholder = document.createElement("span");
			placeholder.textContent = "封面无法预览";
			els.coverPreview.appendChild(placeholder);
		});
		els.coverPreview.appendChild(image);
	}

	function updatePreviewLink() {
		const post = state.current;
		if (!post || !state.session) {
			els.previewLink.href = "#";
			return;
		}
		els.previewLink.href = `${state.session.blogUrl}${post.url}`;
	}

	function populateEditor(post) {
		const fm = post.frontmatter || {};
		els.titleInput.value = fm.title || "";
		els.slugInput.value = post.file.replace(/\.(md|mdx)$/i, "");
		els.slugInput.disabled = true;
		els.slugPill.textContent = post.file.replace(/\.(md|mdx)$/i, "");
		els.publishedInput.value = fm.published || "";
		els.updatedInput.value = fm.updated || "";
		els.descriptionInput.value = fm.description || "";
		els.imageInput.value = fm.image || "";
		els.tagsInput.value = Array.isArray(fm.tags) ? fm.tags.join(", ") : "";
		els.categoryInput.value = fm.category || "";
		els.langInput.value = fm.lang || "zh_CN";
		els.priorityInput.value =
			fm.priority === undefined || fm.priority === null
				? ""
				: String(fm.priority);
		els.draftInput.checked = fm.draft === true;
		els.pinnedInput.checked = fm.pinned === true;
		els.commentInput.checked = fm.comment !== false;
		els.authorInput.value = fm.author || "";
		els.sourceLinkInput.value = fm.sourceLink || "";
		els.licenseNameInput.value = fm.licenseName || "";
		els.licenseUrlInput.value = fm.licenseUrl || "";
		els.aliasInput.value = fm.alias || "";
		els.permalinkInput.value = fm.permalink || "";
		els.encryptedInput.checked = fm.encrypted === true;
		els.hideHomeContentInput.checked = fm.hideHomeContent === true;
		els.passwordInput.value = fm.password || "";
		els.passwordHintInput.value = fm.passwordHint || "";
		els.bodyInput.value = String(post.body || "").replace(/^\n+/, "");
		els.editorDate.textContent = fm.published || "未设置日期";
		els.editorStatus.textContent = postStatus({ draft: fm.draft === true });
		setMobileWorkspace(false);
		setCoverPreview(fm.image || "");
		updatePreviewLink();
		renderPreview();
		setDirty(false);
		els.editorView.scrollTop = 0;
	}

	function schedulePreview() {
		clearTimeout(state.previewTimer);
		state.previewTimer = setTimeout(renderPreview, 120);
	}

	function sanitizePreview(html) {
		const template = document.createElement("template");
		template.innerHTML = html;
		template.content
			.querySelectorAll(
				"script, iframe, object, embed, link, meta, style, base, form, input, button",
			)
			.forEach((node) => node.remove());
		for (const node of template.content.querySelectorAll("*")) {
			for (const attr of Array.from(node.attributes)) {
				const name = attr.name.toLowerCase();
				const value = String(attr.value || "");
				if (
					name.startsWith("on") ||
					/^\s*javascript:/i.test(value) ||
					(name === "srcdoc" && value)
				) {
					node.removeAttribute(attr.name);
				}
			}
			if (node.tagName === "A") {
				node.setAttribute("target", "_blank");
				node.setAttribute("rel", "noreferrer");
			}
		}
		return template.content;
	}

	function renderPreview() {
		const body = els.bodyInput.value;
		if (window.marked?.parse) {
			try {
				const html = window.marked.parse(body, {
					gfm: true,
					breaks: true,
				});
				els.preview.replaceChildren(sanitizePreview(html));
			} catch {
				els.preview.textContent = body;
			}
		} else {
			els.preview.textContent = body;
		}
		const count = body.replace(/\s/g, "").length;
		els.wordCount.textContent = `${count} 字`;
	}

	function setBusy(busy) {
		state.busy = busy;
		els.saveBtn.disabled = busy;
		els.reloadPostBtn.disabled = busy;
		els.trashBtn.disabled = busy;
		els.saveTravelBtn.disabled = busy;
		els.buildOnlyBtn.disabled =
			busy || Boolean(state.publishStatus?.syncEnabled);
		els.publishBtn.disabled =
			busy ||
			Boolean(state.publishStatus?.syncEnabled) ||
			!state.publishStatus?.canPublish;
	}

	function setMobileWorkspace(preview) {
		els.workspace.classList.toggle("show-preview", preview);
		els.mobileEditTab.classList.toggle("is-active", !preview);
		els.mobilePreviewTab.classList.toggle("is-active", preview);
		els.mobilePreviewBtn.textContent = preview ? "返回编辑" : "切换预览";
	}

	async function selectPost(file, { skipGuard = false } = {}) {
		if (!skipGuard && !(await guardDirty())) return;
		if (!skipGuard && !(await guardTravelDirty())) return;
		try {
			const data = await api(`/api/post?file=${encodeURIComponent(file)}`);
			state.current = data.post;
			populateEditor(state.current);
			setView("editor");
			renderList();
		} catch (error) {
			toast(error.message, true);
		}
	}

	function collectFrontmatter() {
		const base = { ...(state.current?.frontmatter || {}) };
		for (const key of INTERNAL_KEYS) delete base[key];
		base.title = els.titleInput.value.trim();
		base.published = els.publishedInput.value.trim();
		base.updated = els.updatedInput.value.trim();
		base.description = els.descriptionInput.value;
		base.image = els.imageInput.value.trim();
		base.tags = els.tagsInput.value
			.split(/[,，]/)
			.map((tag) => tag.trim())
			.filter(Boolean);
		base.category = els.categoryInput.value.trim();
		base.lang = els.langInput.value;
		base.draft = els.draftInput.checked;
		base.pinned = els.pinnedInput.checked;
		base.comment = els.commentInput.checked;
		base.priority =
			els.priorityInput.value === ""
				? ""
				: Number(els.priorityInput.value);
		base.author = els.authorInput.value.trim();
		base.sourceLink = els.sourceLinkInput.value.trim();
		base.licenseName = els.licenseNameInput.value.trim();
		base.licenseUrl = els.licenseUrlInput.value.trim();
		base.alias = els.aliasInput.value.trim();
		base.permalink = els.permalinkInput.value.trim();
		base.encrypted = els.encryptedInput.checked;
		if (els.hideHomeContentInput.checked) {
			base.hideHomeContent = true;
		} else if (
			Object.prototype.hasOwnProperty.call(
				state.current?.frontmatter || {},
				"hideHomeContent",
			)
		) {
			base.hideHomeContent = false;
		} else {
			delete base.hideHomeContent;
		}
		base.password = els.passwordInput.value;
		base.passwordHint = els.passwordHintInput.value.trim();
		return base;
	}

	async function savePost() {
		if (!state.current || state.busy) return;
		const frontmatter = collectFrontmatter();
		if (!frontmatter.title) {
			toast("标题不能为空", true);
			return;
		}
		if (!DATE_RE.test(frontmatter.published)) {
			toast("发布日期需要 YYYY-MM-DD 或 ISO 时间", true);
			return;
		}
		els.saveBtn.disabled = true;
		try {
			const data = await api("/api/post", {
				method: "PUT",
				body: JSON.stringify({
					file: state.current.file,
					frontmatter,
					body: els.bodyInput.value,
				}),
			});
			state.current = data.post;
			state.dirty = false;
			setDirty(false);
			els.slugPill.textContent = state.current.file.replace(
				/\.(md|mdx)$/i,
				"",
			);
			els.editorDate.textContent =
				state.current.frontmatter.published || "未设置日期";
			els.editorStatus.textContent = postStatus({
				draft: state.current.frontmatter.draft === true,
			});
			setCoverPreview(state.current.frontmatter.image || "");
			updatePreviewLink();
			await loadPosts();
			toast("已保存");
		} catch (error) {
			toast(error.message, true);
		} finally {
			els.saveBtn.disabled = state.busy;
		}
	}

	function applyToolbarCommand(command) {
		const textarea = els.bodyInput;
		const start = textarea.selectionStart;
		const end = textarea.selectionEnd;
		const value = textarea.value;
		const selected = value.slice(start, end);

		const replaceSelection = (text, cursorOffset = text.length) => {
			textarea.setRangeText(text, start, end, "end");
			textarea.selectionStart = textarea.selectionEnd =
				start + cursorOffset;
			textarea.focus();
			textarea.dispatchEvent(new Event("input", { bubbles: true }));
		};

		switch (command) {
			case "bold":
				replaceSelection(`**${selected || "加粗文字"}**`);
				break;
			case "italic":
				replaceSelection(`*${selected || "斜体文字"}*`);
				break;
			case "code":
				replaceSelection(`\`${selected || "代码"}\``);
				break;
			case "h2": {
				const lineStart = value.lastIndexOf("\n", start - 1) + 1;
				textarea.setRangeText("## ", lineStart, lineStart, "end");
				textarea.selectionStart = textarea.selectionEnd = end + 3;
				textarea.focus();
				textarea.dispatchEvent(new Event("input", { bubbles: true }));
				break;
			}
			case "quote": {
				const lineStart = value.lastIndexOf("\n", start - 1) + 1;
				textarea.setRangeText("> ", lineStart, lineStart, "end");
				textarea.selectionStart = textarea.selectionEnd = end + 2;
				textarea.focus();
				textarea.dispatchEvent(new Event("input", { bubbles: true }));
				break;
			}
			case "ul":
			case "ol": {
				const chunk = selected || "";
				const lines = chunk.split("\n");
				const prefix = command === "ul" ? "- " : "1. ";
				const next = lines.map((line) => `${prefix}${line}`).join("\n");
				replaceSelection(next);
				break;
			}
			case "link": {
				const url = window.prompt("链接地址", "https://");
				if (!url) return;
				replaceSelection(`[${selected || "链接文字"}](${url})`);
				break;
			}
			case "codeblock":
				replaceSelection(
					`\n\`\`\`\n${selected || "代码"}\n\`\`\`\n`,
				);
				break;
			case "hr":
				replaceSelection("\n\n---\n\n");
				break;
			case "image":
				pickBodyImage();
				break;
			default:
				break;
		}
	}

	function pickBodyImage() {
		const input = document.createElement("input");
		input.type = "file";
		input.accept = "image/png,image/jpeg,image/webp";
		input.addEventListener("change", async () => {
			const file = input.files?.[0];
			if (!file) return;
			try {
				toast("图片上传中…");
				const uploaded = await uploadImage(file);
				const textarea = els.bodyInput;
				const cursor = textarea.selectionStart;
				const alt = file.name.replace(/\.[^.]+$/, "");
				const snippet = `![${alt}](${uploaded.url})`;
				textarea.setRangeText(snippet, cursor, cursor, "end");
				textarea.selectionStart = textarea.selectionEnd =
					cursor + snippet.length;
				textarea.focus();
				textarea.dispatchEvent(new Event("input", { bubbles: true }));
				toast("图片已插入");
			} catch (error) {
				toast(error.message, true);
			}
		});
		input.click();
	}

	function readFileAsDataUrl(file) {
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(String(reader.result || ""));
			reader.onerror = () => reject(new Error("读取图片失败"));
			reader.readAsDataURL(file);
		});
	}

	async function uploadImage(file) {
		const dataUrl = await readFileAsDataUrl(file);
		return api("/api/upload", {
			method: "POST",
			body: JSON.stringify({ filename: file.name, dataUrl }),
		});
	}

	function showModal({ title, content, confirmText = "确认", onConfirm, onCancel }) {
		els.modalBackdrop.hidden = false;
		els.modalTitle.textContent = title;
		els.modalMessage.innerHTML = content;
		els.modalConfirm.textContent = confirmText;
		els.modalConfirm.disabled = false;
		const close = () => {
			els.modalBackdrop.hidden = true;
			els.modalMessage.innerHTML = "";
			document.removeEventListener("keydown", onKeydown);
		};
		const onKeydown = (event) => {
			if (event.key === "Escape") {
				close();
				onCancel?.();
			}
		};
		document.addEventListener("keydown", onKeydown);
		els.modalCancel.onclick = () => {
			close();
			onCancel?.();
		};
		els.modalBackdrop.onclick = (event) => {
			if (event.target === els.modalBackdrop) {
				close();
				onCancel?.();
			}
		};
		els.modalConfirm.onclick = async () => {
			els.modalConfirm.disabled = true;
			try {
				const result = await onConfirm?.();
				if (result !== false) close();
			} catch (error) {
				toast(error.message, true);
			} finally {
				els.modalConfirm.disabled = false;
			}
		};
		const firstInput = els.modalMessage.querySelector("input, textarea");
		setTimeout(() => firstInput?.focus(), 30);
	}

	function confirmAction(title, message, confirmText = "确认") {
		return new Promise((resolve) => {
			showModal({
				title,
				content: escapeHtml(message).replace(/\n/g, "<br>"),
				confirmText,
				onConfirm: () => {
					resolve(true);
					return true;
				},
				onCancel: () => resolve(false),
			});
		});
	}

	async function guardDirty() {
		if (!state.dirty) return true;
		return confirmAction(
			"有未保存的修改",
			"继续操作会丢失当前文章的修改，确定继续吗？",
			"仍然继续",
		);
	}

	function setTravelDirty(dirty) {
		state.travelDirty = dirty;
		els.travelState.classList.toggle("is-dirty", dirty);
		els.travelStateText.textContent = dirty ? "未保存" : "已同步";
	}

	async function guardTravelDirty() {
		if (!state.travelDirty) return true;
		const ok = await confirmAction(
			"旅行微调尚未保存",
			"继续操作会丢失这次位置城市修改，确定继续吗？",
			"仍然离开",
		);
		if (ok) setTravelDirty(false);
		return ok;
	}

	function renderTravel() {
		els.travelEditList.innerHTML = "";
		if (!state.travel.length) {
			const empty = document.createElement("div");
			empty.className = "travel-edit-row";
			empty.textContent = "没有可编辑的旅行地点。";
			els.travelEditList.appendChild(empty);
			return;
		}
		for (const place of state.travel) {
			const row = document.createElement("div");
			row.className = "travel-edit-row";
			const label = document.createElement("label");
			label.className = "travel-edit-place";
			label.htmlFor = `travel-city-${place.slug}`;
			const name = document.createElement("strong");
			name.textContent = place.name || place.slug;
			const region = document.createElement("small");
			region.textContent = place.region || "";
			label.append(name, region);
			const input = document.createElement("input");
			input.className = "travel-edit-input";
			input.id = `travel-city-${place.slug}`;
			input.type = "text";
			input.value = (place.cities || []).join("、");
			input.dataset.travelSlug = place.slug;
			input.placeholder = "城市名，用逗号分隔";
			row.append(label, input);
			els.travelEditList.appendChild(row);
		}
	}

	async function loadTravel() {
		try {
			const data = await api("/api/travel");
			state.travel = data.places || [];
			renderTravel();
			setTravelDirty(false);
		} catch (error) {
			toast(error.message, true);
		}
	}

	async function saveTravel() {
		if (state.busy) return;
		const places = $$("#travelEditList input[data-travel-slug]").map(
			(input) => ({
				slug: input.dataset.travelSlug,
				cities: input.value
					.split(/[,，、\n]+/)
					.map((city) => city.trim())
					.filter(Boolean),
			}),
		);
		if (!places.length) return;
		setBusy(true);
		try {
			const data = await api("/api/travel", {
				method: "PUT",
				body: JSON.stringify({ places }),
			});
			state.travel = data.places || [];
			renderTravel();
			setTravelDirty(false);
			toast("旅行微调已保存");
			if (!els.publishView.hidden) await loadPublishStatus();
		} catch (error) {
			toast(error.message, true);
		} finally {
			setBusy(false);
		}
	}

	function showTravel() {
		return (async () => {
			if (!(await guardDirty())) return;
			if (!(await guardTravelDirty())) return;
			setView("travel");
			await loadTravel();
		})();
	}

	async function startNewPost() {
		if (!(await guardDirty())) return;
		if (!(await guardTravelDirty())) return;
		const defaultSlug = `post-${today().replace(/-/g, "")}`;
		showModal({
			title: "新建文章",
			content: `
				<div class="modal-form">
					<label class="field">
						<span>标题</span>
						<input id="newTitle" type="text" placeholder="文章标题" maxlength="300" />
					</label>
					<label class="field">
						<span>slug / 文件名</span>
						<input id="newSlug" type="text" value="${escapeHtml(defaultSlug)}" />
						<small>小写字母、数字、连字符；创建后不可修改。</small>
					</label>
				</div>`,
			confirmText: "创建草稿",
			onConfirm: async () => {
				const title = document.getElementById("newTitle")?.value.trim();
				const slug = document.getElementById("newSlug")?.value.trim();
				if (!title) throw new Error("请填写标题");
				if (!SLUG_RE.test(slug || "")) {
					throw new Error("slug 只能是小写字母、数字和连字符");
				}
				const data = await api("/api/posts", {
					method: "POST",
					body: JSON.stringify({
						slug,
						frontmatter: {
							title,
							published: today(),
							description: "",
							image: "",
							tags: [],
							category: "",
							lang: "zh_CN",
							draft: true,
							pinned: false,
							comment: true,
						},
						body: `# ${title}\n\n`,
					}),
				});
				await loadPosts();
				await selectPost(data.post.file, { skipGuard: true });
				toast("草稿已创建");
				return true;
			},
		});
	}

	async function trashCurrent() {
		if (!state.current || state.busy) return;
		if (!(await guardDirty())) return;
		const confirmed = await confirmAction(
			"移入回收站",
			`「${state.current.frontmatter.title || state.current.file}」将从文章目录移到 cache/admin-trash，之后可以手动恢复。`,
			"移入回收站",
		);
		if (!confirmed) return;
		try {
			await api("/api/post", {
				method: "DELETE",
				body: JSON.stringify({ file: state.current.file }),
			});
			state.current = null;
			setDirty(false);
			await loadPosts();
			setView("empty");
			toast("已移入回收站");
		} catch (error) {
			toast(error.message, true);
		}
	}

	function showPublish() {
		return (async () => {
			if (!(await guardDirty())) return;
			if (!(await guardTravelDirty())) return;
			setDirty(false);
			setView("publish");
			els.publishView.scrollTop = 0;
			await loadPublishStatus();
		})();
	}

	function renderChangeList(container, changes, emptyText) {
		container.innerHTML = "";
		if (!changes?.length) {
			const empty = document.createElement("div");
			empty.className = "post-empty";
			empty.textContent = emptyText;
			container.appendChild(empty);
			return;
		}
		for (const change of changes) {
			const row = document.createElement("div");
			row.className = "change-row";
			const status = document.createElement("span");
			status.className = "change-status";
			status.textContent = change.status || "M";
			row.appendChild(status);
			const pathEl = document.createElement("span");
			pathEl.className = "change-path";
			pathEl.textContent = change.path;
			row.appendChild(pathEl);
			container.appendChild(row);
		}
	}

	function renderPublishStatus(status) {
		state.publishStatus = status;
		els.branchPill.textContent = status.branch || "—";
		els.lastCommit.textContent = status.lastCommit || "—";
		els.productionLink.href = status.productionUrl || "#";
		els.productionLink.textContent = status.productionUrl || "—";
		els.contentCount.textContent = String(status.contentChanges?.length || 0);
		renderChangeList(
			els.contentChanges,
			status.contentChanges,
			"没有文章、文章图片或旅行微调改动",
		);
		renderChangeList(
			els.otherChanges,
			status.otherChanges,
			"没有其他未提交改动",
		);
		if (status.otherChanges?.length) {
			els.otherChangesWrap.hidden = false;
			const summary = els.otherChangesWrap.querySelector("summary");
			if (summary) {
				summary.textContent = `其他未提交改动（${status.otherChanges.length}，不会发布）`;
			}
		} else {
			els.otherChangesWrap.hidden = true;
		}
		els.syncNotice.hidden = !status.syncEnabled;
		if (status.syncEnabled) {
			els.syncNotice.className = "notice error";
			els.syncNotice.textContent =
				"ENABLE_CONTENT_SYNC 当前不是 false，管理台已禁用构建和发布。请先在 .env 中设为 false。";
		}
		const title = state.current?.frontmatter?.title;
		const currentPath = state.current
			? `src/content/posts/${state.current.file}`
			: "";
		const currentPostChanged = Boolean(
			currentPath &&
				status.contentChanges?.some(
					(change) => change.path === currentPath,
				),
		);
		if (!els.commitMessage.value.trim()) {
			els.commitMessage.value =
				currentPostChanged && title
					? `更新文章：${title}`
					: "更新博客内容";
		}
		setBusy(state.busy);
	}

	async function loadPublishStatus() {
		try {
			const data = await api("/api/publish/status");
			renderPublishStatus(data.status);
		} catch (error) {
			toast(error.message, true);
		}
	}

	function setLog(text, label) {
		els.terminalStatus.textContent = label;
		els.publishLog.textContent = text || "…";
		els.publishLog.scrollTop = els.publishLog.scrollHeight;
	}

	async function buildOnly() {
		if (state.busy) return;
		setBusy(true);
		setLog("正在执行 pnpm build…", "构建中");
		try {
			const { data } = await apiRaw("/api/build", { method: "POST" });
			const build = data.build;
			setLog(
				build?.output || data.error || "没有输出",
				build?.code === 0 ? "构建成功" : "构建失败",
			);
			toast(
				build?.code === 0 ? "构建成功" : "构建失败，请查看日志",
				build?.code !== 0,
			);
		} catch (error) {
			setLog(error.message, "构建失败");
			toast(error.message, true);
		} finally {
			setBusy(false);
			await loadPublishStatus();
		}
	}

	async function publishNow() {
		if (state.busy || !state.publishStatus) return;
		if (state.dirty) {
			toast("请先保存当前文章", true);
			return;
		}
		if (!state.publishStatus.canPublish) {
			toast("当前没有可发布的文章/图片/旅行微调改动，或不在 main 分支", true);
			return;
		}
		const message = els.commitMessage.value.trim();
		if (!message) {
			toast("请填写提交信息", true);
			return;
		}
		const count = state.publishStatus.contentChanges.length;
		const confirmed = await confirmAction(
			"构建并推送到 main",
			`将先执行 pnpm build，成功后提交并 push 到 origin/main。\n\n本次会提交 ${count} 个文章/图片/旅行微调文件：\n${state.publishStatus.contentChanges
				.slice(0, 8)
				.map((item) => `${item.status} ${item.path}`)
				.join("\n")}${count > 8 ? "\n…" : ""}\n\n提交信息：${message}`,
			"构建并推送",
		);
		if (!confirmed) return;

		setBusy(true);
		setLog("正在执行 pnpm build…", "构建中");
		try {
			const { data } = await apiRaw("/api/publish", {
				method: "POST",
				body: JSON.stringify({ message, confirm: true }),
			});
			const buildText = data.build?.output || "";
			if (data.ok) {
				const pushText = [
					data.push?.stdout,
					data.push?.stderr,
				]
					.filter(Boolean)
					.join("\n");
				setLog(
					`${buildText}\n\n──────── push ────────\n${pushText || "push 完成"}\n\ncommit ${data.commit}`,
					"已推送",
				);
				toast(`已推送 ${data.commit}，Vercel 将自动部署`);
			} else if (data.stage === "build") {
				setLog(
					`${buildText}\n\n构建失败，未提交、未推送。`,
					"构建失败",
				);
				toast("构建失败，未提交", true);
			} else if (data.stage === "push") {
				setLog(
					`${buildText}\n\n──────── push ────────\n${data.error || "push 失败"}\n\n本地 commit: ${data.commit}`,
					"推送失败",
				);
				toast("推送失败，本地 commit 已保留", true);
			} else {
				setLog(
					`${buildText}\n\n${data.error || "发布失败"}`,
					"发布失败",
				);
				toast(data.error || "发布失败", true);
			}
		} catch (error) {
			setLog(error.message, "发布失败");
			toast(error.message, true);
		} finally {
			setBusy(false);
			await loadPublishStatus();
		}
	}

	function bindEvents() {
		els.newPostBtn.addEventListener("click", startNewPost);
		els.emptyNewBtn.addEventListener("click", startNewPost);
		els.searchInput.addEventListener("input", () => {
			state.search = els.searchInput.value;
			renderList();
		});
		els.filterTabs.addEventListener("click", (event) => {
			const button = event.target.closest("button[data-filter]");
			if (!button) return;
			state.filter = button.dataset.filter;
			$$("#filterTabs button").forEach((item) => {
				item.classList.toggle("is-active", item === button);
			});
			renderList();
		});
		els.backBtn.addEventListener("click", async () => {
			if (!(await guardDirty())) return;
			state.current = null;
			setDirty(false);
			setView("empty");
			renderList();
		});
		els.saveBtn.addEventListener("click", savePost);
		els.reloadPostBtn.addEventListener("click", reloadCurrentPost);
		els.trashBtn.addEventListener("click", trashCurrent);
		els.openTravelBtn.addEventListener("click", showTravel);
		els.openPublishBtn.addEventListener("click", showPublish);
		els.travelBackBtn.addEventListener("click", async () => {
			if (!(await guardTravelDirty())) return;
			setView(state.current ? "editor" : "empty");
		});
		els.travelReloadBtn.addEventListener("click", async () => {
			if (!(await guardTravelDirty())) return;
			await loadTravel();
			toast("已重新读取旅行配置");
		});
		els.saveTravelBtn.addEventListener("click", saveTravel);
		els.travelEditList.addEventListener("input", (event) => {
			const input = event.target.closest("input[data-travel-slug]");
			if (!input) return;
			setTravelDirty(true);
			input.closest(".travel-edit-row")?.classList.add("is-dirty");
		});
		els.publishBackBtn.addEventListener("click", () => {
			setView(state.current ? "editor" : "empty");
		});
		els.refreshStatusBtn.addEventListener("click", loadPublishStatus);
		els.buildOnlyBtn.addEventListener("click", buildOnly);
		els.publishBtn.addEventListener("click", publishNow);
		els.modalCancel.addEventListener("click", () => {
			els.modalBackdrop.hidden = true;
			els.modalMessage.innerHTML = "";
		});

		els.editorToolbar.addEventListener("click", (event) => {
			const button = event.target.closest("button[data-cmd]");
			if (!button) return;
			applyToolbarCommand(button.dataset.cmd);
		});

		els.mobilePreviewBtn.addEventListener("click", () => {
			setMobileWorkspace(false);
		});
		els.mobileEditTab.addEventListener("click", () => {
			setMobileWorkspace(false);
		});
		els.mobilePreviewTab.addEventListener("click", () => {
			setMobileWorkspace(true);
		});

		els.bodyInput.addEventListener("input", () => {
			setDirty(true);
			schedulePreview();
		});
		els.titleInput.addEventListener("input", () => {
			setDirty(true);
		});
		for (const id of [
			"publishedInput",
			"updatedInput",
			"categoryInput",
			"tagsInput",
			"descriptionInput",
			"imageInput",
			"langInput",
			"priorityInput",
			"authorInput",
			"sourceLinkInput",
			"licenseNameInput",
			"licenseUrlInput",
			"aliasInput",
			"permalinkInput",
			"passwordInput",
			"passwordHintInput",
		]) {
			els[id].addEventListener("input", () => {
				if (id === "imageInput") setCoverPreview(els.imageInput.value.trim());
				setDirty(true);
			});
		}
		for (const id of [
			"draftInput",
			"pinnedInput",
			"commentInput",
			"encryptedInput",
			"hideHomeContentInput",
		]) {
			els[id].addEventListener("change", () => {
				if (id === "draftInput") {
					els.editorStatus.textContent = els.draftInput.checked
						? "草稿"
						: "公开";
				}
				setDirty(true);
			});
		}
		els.coverUploadBtn.addEventListener("click", () => {
			els.coverFileInput.click();
		});
		els.coverClearBtn.addEventListener("click", () => {
			els.imageInput.value = "";
			setCoverPreview("");
			setDirty(true);
		});
		els.coverFileInput.addEventListener("change", async () => {
			const file = els.coverFileInput.files?.[0];
			els.coverFileInput.value = "";
			if (!file) return;
			try {
				toast("封面上传中…");
				const uploaded = await uploadImage(file);
				els.imageInput.value = uploaded.url;
				setCoverPreview(uploaded.url);
				setDirty(true);
				toast("封面已更新");
			} catch (error) {
				toast(error.message, true);
			}
		});

		document.addEventListener("keydown", (event) => {
			if (
				(event.metaKey || event.ctrlKey) &&
				event.key.toLowerCase() === "s"
			) {
				if (!els.editorView.hidden) {
					event.preventDefault();
					savePost();
				}
			}
		});

		window.addEventListener("beforeunload", (event) => {
			if (!state.dirty && !state.travelDirty) return;
			event.preventDefault();
			event.returnValue = "";
		});
	}

	async function init() {
		cacheEls();
		try {
			const session = await apiRaw("/api/session");
			if (!session.response.ok || !session.data.ok) {
				throw new Error(session.data.error || "无法连接本地管理服务");
			}
			state.session = session.data;
			state.token = session.data.token;
			els.blogLink.href = `${session.data.blogUrl}/`;
			await loadPosts();
			bindEvents();
			setView("empty");
		} catch (error) {
			toast(error.message, true);
		}
	}

	document.addEventListener("DOMContentLoaded", init);
})();
