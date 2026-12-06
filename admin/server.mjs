#!/usr/bin/env node
/**
 * AIGO Studio — 本地文章管理控制台
 *
 * 只监听 127.0.0.1，通过浏览器管理 src/content/posts。
 * 不参与 Astro 构建，也不会部署到生产站。
 */
import http from "node:http";
import {
	promises as fsp,
	createReadStream,
	readFileSync,
} from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import matter from "gray-matter";
import sharp from "sharp";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const POSTS_DIR = path.join(ROOT, "src", "content", "posts");
const TRAVEL_FILE = path.join(ROOT, "src", "config", "travelConfig.ts");
const PUBLIC_DIR = path.join(ROOT, "public");
const IMAGES_DIR = path.join(PUBLIC_DIR, "images", "posts");
const ADMIN_PUBLIC = path.join(__dirname, "public");
const TRASH_DIR = path.join(ROOT, "cache", "admin-trash");
const MARKED_FILE = path.join(
	ROOT,
	"node_modules",
	"marked",
	"lib",
	"marked.umd.js",
);
const PORT = Number(process.env.ADMIN_PORT || 4400);
const HOST = "127.0.0.1";
const BLOG_URL = process.env.BLOG_URL || "http://localhost:3000";
const PRODUCTION_URL =
	readSiteUrl() || "https://lovedog.blog.tendouaris.fans/";
const TOKEN = crypto.randomBytes(24).toString("hex");
const MAX_JSON_BODY = 1024 * 1024;
const MAX_UPLOAD_BODY = 16 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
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
const FIELD_ORDER = [
	"title",
	"published",
	"updated",
	"description",
	"image",
	"tags",
	"category",
	"lang",
	"draft",
	"pinned",
	"priority",
	"comment",
	"author",
	"sourceLink",
	"licenseName",
	"licenseUrl",
	"alias",
	"permalink",
	"encrypted",
	"password",
	"passwordHint",
	"hideHomeContent",
];
const ALWAYS_FIELDS = new Set([
	"title",
	"published",
	"description",
	"image",
	"tags",
	"category",
	"lang",
	"draft",
	"pinned",
	"comment",
]);

let busy = false;

class HttpError extends Error {
	constructor(status, message) {
		super(message);
		this.status = status;
	}
}

/* ───────────────────────── 基础工具 ───────────────────────── */

function readSiteUrl() {
	try {
		const src = readFileSync(
			path.join(ROOT, "src", "config", "siteConfig.ts"),
			"utf8",
		);
		return src.match(/siteURL:\s*["']([^"']+)["']/)?.[1] || "";
	} catch {
		return "";
	}
}

function readEnvValue(key) {
	try {
		const raw = readFileSync(path.join(ROOT, ".env"), "utf8");
		for (const line of raw.split(/\r?\n/)) {
			const match = line.match(
				/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/,
			);
			if (match?.[1] !== key) continue;
			let value = match[2].trim();
			if (
				(value.startsWith('"') && value.endsWith('"')) ||
				(value.startsWith("'") && value.endsWith("'"))
			) {
				value = value.slice(1, -1);
			}
			return value;
		}
	} catch {
		// .env 不存在时，按 content sync 默认开启处理
	}
	return undefined;
}

function syncEnabled() {
	return readEnvValue("ENABLE_CONTENT_SYNC") !== "false";
}

function assertSyncDisabled() {
	if (syncEnabled()) {
		throw new HttpError(
			409,
			"ENABLE_CONTENT_SYNC 当前不是 false。为避免 sync 脚本重置/自动提交内容，管理台已拒绝写入。请先在 .env 中设为 false。",
		);
	}
}

function isLoopback(remote) {
	const value = String(remote || "").replace(/^::ffff:/, "");
	return value === "127.0.0.1" || value === "::1";
}

function assertHost(req) {
	const host = String(req.headers.host || "").toLowerCase();
	const allowed = new Set([
		`${HOST}:${PORT}`,
		`localhost:${PORT}`,
		`[::1]:${PORT}`,
	]);
	if (!allowed.has(host)) {
		throw new HttpError(403, "Invalid host");
	}
}

function assertWriteOrigin(req) {
	const origin = String(req.headers.origin || "").toLowerCase();
	const allowed = new Set([
		`http://${HOST}:${PORT}`,
		`http://localhost:${PORT}`,
	]);
	if (origin && !allowed.has(origin)) {
		throw new HttpError(403, "Invalid origin");
	}
	const site = String(req.headers["sec-fetch-site"] || "");
	if (site && !["same-origin", "none"].includes(site)) {
		throw new HttpError(403, "Invalid fetch site");
	}
}

function assertToken(req) {
	if (req.headers["x-admin-token"] !== TOKEN) {
		throw new HttpError(403, "缺少或错误的管理令牌");
	}
}

function sendJson(res, status, data) {
	const body = JSON.stringify(data);
	res.writeHead(status, {
		"Content-Type": "application/json; charset=utf-8",
		"Cache-Control": "no-store",
		"X-Content-Type-Options": "nosniff",
	});
	res.end(body);
}

function readJson(req, limit = MAX_JSON_BODY) {
	return new Promise((resolve, reject) => {
		let size = 0;
		const chunks = [];
		req.on("data", (chunk) => {
			size += chunk.length;
			if (size > limit) {
				reject(new HttpError(413, "请求体过大"));
				req.destroy();
				return;
			}
			chunks.push(chunk);
		});
		req.on("end", () => {
			try {
				const text = Buffer.concat(chunks).toString("utf8");
				resolve(text ? JSON.parse(text) : {});
			} catch {
				reject(new HttpError(400, "JSON 解析失败"));
			}
		});
		req.on("error", reject);
	});
}

function safeResolve(base, relative) {
	let decoded;
	try {
		decoded = decodeURIComponent(relative);
	} catch {
		throw new HttpError(400, "Invalid path");
	}
	if (decoded.includes("\0")) throw new HttpError(400, "Invalid path");
	const abs = path.resolve(base, decoded.replace(/^\/+/, ""));
	const rel = path.relative(base, abs);
	if (rel.startsWith("..") || path.isAbsolute(rel)) {
		throw new HttpError(403, "Path escape");
	}
	return abs;
}

function isInside(base, abs) {
	const rel = path.relative(base, abs);
	return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function safePostRelative(file) {
	const normalized = String(file || "").replace(/\\/g, "/");
	if (
		!normalized ||
		normalized.includes("\0") ||
		path.isAbsolute(normalized) ||
		normalized.split("/").includes("..")
	) {
		throw new HttpError(400, "Invalid post path");
	}
	const abs = path.resolve(POSTS_DIR, normalized);
	if (!isInside(POSTS_DIR, abs) || !/\.(md|mdx)$/i.test(abs)) {
		throw new HttpError(400, "Invalid post path");
	}
	return {
		rel: path.relative(POSTS_DIR, abs).replace(/\\/g, "/"),
		abs,
	};
}

function today() {
	const now = new Date();
	const pad = (value) => String(value).padStart(2, "0");
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function encodePath(value) {
	return String(value)
		.split("/")
		.filter(Boolean)
		.map((segment) => encodeURIComponent(segment))
		.join("/");
}

/* ───────────────────────── Front Matter ───────────────────────── */

function readScalar(frontmatterText, key) {
	const match = frontmatterText.match(
		new RegExp(`^${key}\\s*:\\s*(.*)$`, "m"),
	);
	if (!match) return undefined;
	let value = match[1].trim();
	if (
		(value.startsWith('"') && value.endsWith('"')) ||
		(value.startsWith("'") && value.endsWith("'"))
	) {
		value = value.slice(1, -1);
	}
	return value;
}

function normalizeDateValue(value) {
	if (value instanceof Date) return value.toISOString().slice(0, 10);
	if (typeof value === "string") return value.trim();
	return "";
}

function parsePost(raw) {
	const parsed = matter(raw);
	const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
	const frontmatterText = match?.[1] ?? "";
	const data = { ...(parsed.data || {}) };
	for (const key of INTERNAL_KEYS) delete data[key];

	const publishedRaw = readScalar(frontmatterText, "published");
	const updatedRaw = readScalar(frontmatterText, "updated");
	data.published =
		publishedRaw !== undefined
			? publishedRaw
			: normalizeDateValue(data.published);
	data.updated =
		updatedRaw !== undefined
			? updatedRaw
			: data.updated
				? normalizeDateValue(data.updated)
				: "";

	data.title = typeof data.title === "string" ? data.title : "";
	data.description =
		typeof data.description === "string" ? data.description : "";
	data.image = typeof data.image === "string" ? data.image : "";
	data.category = typeof data.category === "string" ? data.category : "";
	data.lang = typeof data.lang === "string" ? data.lang : "";
	data.tags = Array.isArray(data.tags)
		? data.tags.map(String)
		: data.tags == null
			? []
			: [String(data.tags)];
	data.draft = data.draft === true;
	data.pinned = data.pinned === true;
	data.comment = data.comment !== false;

	return { frontmatter: data, body: parsed.content };
}

function yamlScalar(value) {
	if (typeof value === "boolean") return value ? "true" : "false";
	if (typeof value === "number" && Number.isFinite(value)) {
		return String(value);
	}
	if (value === null) return "null";
	if (Array.isArray(value)) {
		return `[${value.map((item) => yamlScalar(item)).join(", ")}]`;
	}
	if (typeof value === "object") {
		return JSON.stringify(value);
	}
	const text = String(value);
	if (text === "") return '""';
	const unsafe =
		/^[\s\-?:]|[\s]$/.test(text) ||
		/[\n\r:#[\]{},&*!|>'"%@`]/.test(text) ||
		/^(?:true|false|null|~|yes|no|on|off)$/i.test(text) ||
		/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) ||
		/^\d{4}-\d{2}-\d{2}/.test(text);
	return unsafe ? JSON.stringify(text) : text;
}

function serializeFrontmatter(frontmatter) {
	const data = { ...frontmatter };
	for (const key of INTERNAL_KEYS) delete data[key];
	const lines = ["---"];
	for (const key of FIELD_ORDER) {
		if (!(key in data)) continue;
		let value = data[key];
		if (value === undefined || value === null) continue;
		if (key === "updated" && String(value).trim() === "") continue;
		if (key === "priority") {
			const number = Number(value);
			if (!Number.isFinite(number)) continue;
			value = number;
		}
		if (key === "tags") {
			value = Array.isArray(value) ? value.map(String) : [];
		}
		if (
			[
				"author",
				"sourceLink",
				"licenseName",
				"licenseUrl",
				"alias",
				"permalink",
				"password",
				"passwordHint",
			].includes(key) &&
			String(value).trim() === ""
		) {
			continue;
		}
		if (key === "encrypted" && value !== true) continue;
		if (
			key === "hideHomeContent" &&
			typeof value !== "boolean"
		) {
			continue;
		}
		if (
			!ALWAYS_FIELDS.has(key) &&
			key !== "updated" &&
			key !== "priority" &&
			typeof value === "string" &&
			value.trim() === ""
		) {
			continue;
		}
		if (key === "published" || key === "updated") {
			lines.push(`${key}: ${String(value).trim()}`);
			continue;
		}
		lines.push(`${key}: ${yamlScalar(value)}`);
	}
	for (const [key, value] of Object.entries(data)) {
		if (
			FIELD_ORDER.includes(key) ||
			INTERNAL_KEYS.has(key) ||
			value === undefined
		) {
			continue;
		}
		lines.push(`${key}: ${yamlScalar(value)}`);
	}
	lines.push("---", "");
	return lines.join("\n");
}

function normalizeString(value, fallback = "") {
	return typeof value === "string" ? value.trim() : fallback;
}

function normalizePathField(value, key) {
	let text = normalizeString(value);
	if (!text) return "";
	text = text.replace(/^\/+|\/+$/g, "");
	if (key === "alias") text = text.replace(/^posts\//, "");
	if (
		!text ||
		text.includes("..") ||
		text.includes("\\") ||
		/\s/.test(text) ||
		!/^[A-Za-z0-9/_-]+$/.test(text)
	) {
		throw new HttpError(400, `${key} 只能是 bare URL 片段`);
	}
	return text;
}

function normalizeIncomingFrontmatter(input, existing = {}) {
	if (!input || typeof input !== "object" || Array.isArray(input)) {
		throw new HttpError(400, "frontmatter 必须是对象");
	}
	const source = { ...existing, ...input };
	for (const key of INTERNAL_KEYS) delete source[key];

	const title = normalizeString(source.title);
	if (!title) throw new HttpError(400, "标题不能为空");
	const published = normalizeString(source.published);
	if (!DATE_RE.test(published)) {
		throw new HttpError(400, "published 需要 YYYY-MM-DD 或 ISO 时间");
	}

	const data = {
		...source,
		title: title.slice(0, 300),
		published,
		description: normalizeString(source.description),
		image: normalizeString(source.image),
		category: normalizeString(source.category),
		lang: normalizeString(source.lang) || "zh_CN",
		tags: Array.isArray(source.tags)
			? source.tags
					.map((tag) => String(tag).trim())
					.filter(Boolean)
			: typeof source.tags === "string"
				? source.tags
						.split(",")
						.map((tag) => tag.trim())
						.filter(Boolean)
				: [],
		draft: source.draft === true,
		pinned: source.pinned === true,
		comment: source.comment !== false,
	};

	const updated = normalizeString(source.updated);
	if (updated) {
		if (!DATE_RE.test(updated)) {
			throw new HttpError(400, "updated 需要 YYYY-MM-DD 或 ISO 时间");
		}
		data.updated = updated;
	} else {
		delete data.updated;
	}

	if (source.priority === "" || source.priority == null) {
		delete data.priority;
	} else {
		const priority = Number(source.priority);
		if (!Number.isFinite(priority)) {
			throw new HttpError(400, "priority 必须是数字");
		}
		data.priority = priority;
	}

	for (const key of [
		"author",
		"sourceLink",
		"licenseName",
		"licenseUrl",
		"password",
		"passwordHint",
	]) {
		data[key] = normalizeString(source[key]);
	}
	data.alias = normalizePathField(source.alias, "alias");
	data.permalink = normalizePathField(source.permalink, "permalink");
	data.encrypted = source.encrypted === true;
	if (typeof source.hideHomeContent === "boolean") {
		data.hideHomeContent = source.hideHomeContent;
	} else {
		delete data.hideHomeContent;
	}
	return data;
}

function postUrl(relativeFile, frontmatter) {
	const stem = relativeFile.replace(/\.(md|mdx)$/i, "");
	const alias = normalizeString(frontmatter.alias);
	const permalink = normalizeString(frontmatter.permalink);
	if (permalink) return `/${encodePath(permalink)}/`;
	if (alias) return `/posts/${encodePath(alias)}/`;
	return `/posts/${encodePath(stem)}/`;
}

async function readPost(file) {
	const { rel, abs } = safePostRelative(file);
	const stat = await fsp.stat(abs);
	const raw = await fsp.readFile(abs, "utf8");
	const parsed = parsePost(raw);
	return {
		file: rel,
		url: postUrl(rel, parsed.frontmatter),
		frontmatter: parsed.frontmatter,
		body: parsed.body,
		mtime: stat.mtimeMs,
	};
}

async function walkPosts(dir, files = []) {
	for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
		if (entry.name.startsWith("_") || entry.name.startsWith(".")) {
			continue;
		}
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			await walkPosts(full, files);
		} else if (/\.(md|mdx)$/i.test(entry.name)) {
			files.push(full);
		}
	}
	return files;
}

async function listPosts() {
	const files = await walkPosts(POSTS_DIR);
	const entries = [];
	for (const abs of files) {
		const file = path.relative(POSTS_DIR, abs).replace(/\\/g, "/");
		try {
			const stat = await fsp.stat(abs);
			const raw = await fsp.readFile(abs, "utf8");
			const parsed = parsePost(raw);
			const data = parsed.frontmatter;
			entries.push({
				file,
				url: postUrl(file, data),
				title: data.title || file.replace(/\.(md|mdx)$/i, ""),
				published: data.published || "",
				updated: data.updated || "",
				draft: data.draft === true,
				category: data.category || "",
				tags: data.tags,
				image: data.image || "",
				pinned: data.pinned === true,
				hasPassword: Boolean(data.password),
				mtime: stat.mtimeMs,
				invalid: false,
			});
		} catch (error) {
			entries.push({
				file,
				url: `/posts/${encodePath(file.replace(/\.(md|mdx)$/i, ""))}/`,
				title: file.replace(/\.(md|mdx)$/i, ""),
				published: "",
				updated: "",
				draft: true,
				category: "",
				tags: [],
				image: "",
				pinned: false,
				hasPassword: false,
				mtime: 0,
				invalid: true,
				error: error instanceof Error ? error.message : String(error),
			});
		}
	}
	entries.sort((a, b) => {
		if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
		return String(b.published).localeCompare(String(a.published));
	});
	return entries;
}

async function writePost(file, frontmatter, body) {
	const { rel, abs } = safePostRelative(file);
	const content =
		serializeFrontmatter(frontmatter) +
		String(body || "").replace(/\r\n/g, "\n");
	const dir = path.dirname(abs);
	await fsp.mkdir(dir, { recursive: true });
	const temp = path.join(
		dir,
		`.${path.basename(abs)}.${process.pid}.${Date.now()}.tmp`,
	);
	await fsp.writeFile(temp, content, "utf8");
	await fsp.rename(temp, abs);
	return rel;
}

/* ───────────────────────── 旅行地点微调 ───────────────────────── */

function readTravelStringField(lines, key) {
	const line = lines.find((item) => item.startsWith(`\t\t${key}:`));
	if (!line) return "";
	const raw = line.slice(line.indexOf(":") + 1).trim().replace(/,$/, "");
	if (raw.startsWith('"')) {
		try {
			return JSON.parse(raw);
		} catch {
			return "";
		}
	}
	if (raw.startsWith("'") && raw.endsWith("'")) {
		return raw.slice(1, -1).replace(/\\'/g, "'");
	}
	return raw;
}

function readTravelCities(lines) {
	const index = lines.findIndex((line) =>
		/^\t\tcities:\s*\[/.test(line),
	);
	if (index < 0) return { index: -1, cities: [] };
	const line = lines[index];
	const start = line.indexOf("[");
	const end = line.lastIndexOf("]");
	if (start < 0 || end < start) {
		throw new HttpError(500, "旅行配置里的 cities 格式无法解析");
	}
	let cities;
	try {
		cities = JSON.parse(line.slice(start, end + 1));
	} catch {
		throw new HttpError(500, "旅行配置里的 cities 格式无法解析");
	}
	if (!Array.isArray(cities) || cities.some((city) => typeof city !== "string")) {
		throw new HttpError(500, "旅行配置里的 cities 必须是字符串数组");
	}
	return { index, cities };
}

function getTravelBlocks(source) {
	const lines = source.replace(/\r\n/g, "\n").split("\n");
	const start = lines.findIndex((line) =>
		line.startsWith("export const travelPlaces"),
	);
	if (start < 0) {
		throw new HttpError(500, "找不到 travelPlaces 配置");
	}
	let end = -1;
	for (let i = start + 1; i < lines.length; i += 1) {
		if (/^\];\s*$/.test(lines[i])) {
			end = i;
			break;
		}
	}
	if (end < 0) {
		throw new HttpError(500, "travelPlaces 数组没有正常结束");
	}

	const blocks = [];
	let current = null;
	for (let i = start + 1; i < end; i += 1) {
		const line = lines[i];
		if (/^\t\{\s*$/.test(line)) {
			current = { start: i, end: -1, lines: [] };
			continue;
		}
		if (current && /^\t\},?\s*$/.test(line)) {
			current.end = i;
			current.lines = lines.slice(current.start + 1, i);
			blocks.push(current);
			current = null;
		}
	}
	if (!blocks.length) {
		throw new HttpError(500, "travelPlaces 配置里没有地点");
	}
	return { lines, blocks };
}

async function readTravelPlaces() {
	const source = await fsp.readFile(TRAVEL_FILE, "utf8");
	const { blocks } = getTravelBlocks(source);
	return blocks
		.map((block) => ({
			name: readTravelStringField(block.lines, "name"),
			region: readTravelStringField(block.lines, "region"),
			slug: readTravelStringField(block.lines, "slug"),
			cities: readTravelCities(block.lines).cities,
		}))
		.filter((place) => place.name && place.slug);
}

function formatTravelCities(cities) {
	return `[${cities.map((city) => JSON.stringify(city)).join(", ")}]`;
}

async function updateTravelCities(input) {
	if (!Array.isArray(input)) {
		throw new HttpError(400, "places 必须是数组");
	}
	const places = await readTravelPlaces();
	const validSlugs = new Set(places.map((place) => place.slug));
	const updates = new Map();
	for (const item of input) {
		if (!item || typeof item !== "object") {
			throw new HttpError(400, "地点格式不正确");
		}
		const slug = String(item.slug || "").trim();
		if (!validSlugs.has(slug)) {
			throw new HttpError(400, `未知地点：${slug || "(空)"}`);
		}
		if (updates.has(slug)) {
			throw new HttpError(400, `地点重复：${slug}`);
		}
		if (!Array.isArray(item.cities)) {
			throw new HttpError(400, `${slug} 的 cities 必须是数组`);
		}
		const cities = [];
		for (const raw of item.cities) {
			const city = String(raw ?? "").trim();
			if (!city) continue;
			if (city.length > 40 || /[\0\r\n]/.test(city)) {
				throw new HttpError(400, `${slug} 包含无效城市名`);
			}
			if (!cities.includes(city)) cities.push(city);
		}
		if (cities.length > 20) {
			throw new HttpError(400, `${slug} 的城市数量不能超过 20 个`);
		}
		updates.set(slug, cities);
	}
	if (!updates.size) return places;

	const source = await fsp.readFile(TRAVEL_FILE, "utf8");
	const normalized = source.replace(/\r\n/g, "\n");
	const { lines, blocks } = getTravelBlocks(normalized);
	const edits = [];
	for (const block of blocks) {
		const slug = readTravelStringField(block.lines, "slug");
		if (!updates.has(slug)) continue;
		const cities = updates.get(slug);
		const cityField = readTravelCities(block.lines);
		const lineIndex =
			cityField.index >= 0
				? block.start + 1 + cityField.index
				: -1;
		if (cities.length === 0) {
			if (lineIndex >= 0) {
				edits.push({ start: lineIndex, deleteCount: 1, insert: [] });
			}
			continue;
		}
		const line = `\t\tcities: ${formatTravelCities(cities)},`;
		if (lineIndex >= 0) {
			edits.push({ start: lineIndex, deleteCount: 1, insert: [line] });
		} else {
			let insertAt = block.lines.findIndex((item) =>
				item.startsWith("\t\talbumImages:"),
			);
			if (insertAt < 0) insertAt = block.lines.length;
			edits.push({
				start: block.start + 1 + insertAt,
				deleteCount: 0,
				insert: [line],
			});
		}
	}
	if (!edits.length) return places;
	edits.sort((a, b) => b.start - a.start);
	for (const edit of edits) {
		lines.splice(edit.start, edit.deleteCount, ...edit.insert);
	}
	let output = lines.join("\n");
	if (!output.endsWith("\n")) output += "\n";
	const temp = path.join(
		path.dirname(TRAVEL_FILE),
		`.travelConfig.${process.pid}.${Date.now()}.tmp`,
	);
	await fsp.writeFile(temp, output, "utf8");
	await fsp.rename(temp, TRAVEL_FILE);

	const updated = await readTravelPlaces();
	for (const [slug, cities] of updates) {
		const place = updated.find((item) => item.slug === slug);
		if (!place || place.cities.join("\0") !== cities.join("\0")) {
			throw new HttpError(500, `旅行配置写入后校验失败：${slug}`);
		}
	}
	return updated;
}


/* ───────────────────────── 图片上传 ───────────────────────── */

function slugifyFilename(value) {
	return (
		String(value || "")
			.toLowerCase()
			.replace(/\.[a-z0-9]+$/i, "")
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, 48) || "image"
	);
}

async function saveUpload({ filename, dataUrl }) {
	const match = String(dataUrl || "").match(
		/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/i,
	);
	if (!match) {
		throw new HttpError(400, "只支持 PNG / JPEG / WebP 图片");
	}
	const buffer = Buffer.from(match[2], "base64");
	if (!buffer.length || buffer.length > MAX_UPLOAD_BYTES) {
		throw new HttpError(413, "图片大小需在 10MB 以内");
	}

	let metadata;
	try {
		metadata = await sharp(buffer, { failOn: "error" }).metadata();
	} catch {
		throw new HttpError(400, "无法识别这张图片");
	}
	if (!["png", "jpeg", "webp"].includes(metadata.format)) {
		throw new HttpError(400, "只支持 PNG / JPEG / WebP 图片");
	}

	const output = await sharp(buffer)
		.rotate()
		.resize({
			width: 1600,
			height: 1600,
			fit: "inside",
			withoutEnlargement: true,
		})
		.webp({ quality: 82 })
		.toBuffer({ resolveWithObject: true });

	await fsp.mkdir(IMAGES_DIR, { recursive: true });
	const base = slugifyFilename(filename);
	const name = `${base}-${Date.now()}.webp`;
	await fsp.writeFile(path.join(IMAGES_DIR, name), output.data);
	return {
		url: `/images/posts/${name}`,
		width: output.info.width,
		height: output.info.height,
		size: output.data.length,
	};
}

/* ───────────────────────── Git / 构建 / 发布 ───────────────────────── */

function stripAnsi(value) {
	return value.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "");
}

async function runGit(args, timeout = 30000) {
	try {
		const { stdout, stderr } = await execFileAsync("git", args, {
			cwd: ROOT,
			windowsHide: true,
			timeout,
			maxBuffer: 20 * 1024 * 1024,
		});
		return { stdout: stdout.trim(), stderr: stderr.trim() };
	} catch (error) {
		const detail =
			typeof error === "object" && error && "stderr" in error
				? String(error.stderr || "")
				: error instanceof Error
					? error.message
					: String(error);
		throw new HttpError(
			500,
			`git ${args[0]} 失败：${stripAnsi(detail).trim() || "未知错误"}`,
		);
	}
}

function parseStatusZ(raw) {
	const parts = raw.split("\0");
	const entries = [];
	for (let i = 0; i < parts.length; i++) {
		const entry = parts[i];
		if (!entry) continue;
		const status = entry.slice(0, 2);
		let file = entry.slice(3);
		if (status[0] === "R" || status[0] === "C") {
			i += 1;
		}
		file = file.replace(/\\/g, "/");
		entries.push({ status: status.trim() || status, path: file });
	}
	return entries;
}

function isPublishablePath(file) {
	return (
		file.startsWith("src/content/posts/") ||
		file.startsWith("public/images/posts/") ||
		file === "src/config/travelConfig.ts"
	);
}

async function getGitStatus() {
	const branch = (await runGit(["branch", "--show-current"])).stdout;
	const raw = (await runGit(["status", "--porcelain=v1", "-z"])).stdout;
	const changes = parseStatusZ(raw);
	const contentChanges = changes.filter((item) =>
		isPublishablePath(item.path),
	);
	const otherChanges = changes.filter(
		(item) => !isPublishablePath(item.path),
	);
	const lastCommit = (
		await runGit(["log", "-1", "--pretty=format:%h%x09%s"])
	).stdout;
	return {
		branch,
		contentChanges,
		otherChanges,
		lastCommit,
		syncEnabled: syncEnabled(),
		productionUrl: PRODUCTION_URL,
		blogUrl: BLOG_URL,
		canPublish:
			branch === "main" &&
			contentChanges.length > 0 &&
			!syncEnabled(),
	};
}

function runBuild() {
	return new Promise((resolve) => {
		const child =
			process.platform === "win32"
				? spawn(
						process.env.ComSpec || "cmd.exe",
						["/d", "/s", "/c", "pnpm build"],
						{
							cwd: ROOT,
							windowsHide: true,
							env: process.env,
						},
					)
				: spawn("pnpm", ["build"], {
						cwd: ROOT,
						windowsHide: true,
						env: process.env,
					});
		let output = "";
		let settled = false;
		const append = (data) => {
			output += data.toString();
			if (output.length > 400000) output = output.slice(-400000);
		};
		child.stdout?.on("data", append);
		child.stderr?.on("data", append);
		const finish = (code) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			resolve({
				code,
				output: stripAnsi(output).trim(),
			});
		};
		const timer = setTimeout(() => {
			try {
				if (process.platform === "win32" && child.pid) {
					spawn(
						"taskkill",
						["/pid", String(child.pid), "/T", "/F"],
						{ windowsHide: true },
					);
				} else {
					child.kill("SIGTERM");
				}
			} catch {
				// ignore
			}
			finish(-1);
		}, 15 * 60 * 1000);
		child.on("error", (error) => {
			append(String(error));
			finish(-1);
		});
		child.on("close", (code) => finish(code ?? -1));
	});
}

async function publish({ message, confirm }) {
	if (confirm !== true) {
		throw new HttpError(400, "发布需要确认");
	}
	const commitMessage = String(message || "").trim();
	if (!commitMessage || commitMessage.length > 200 || /[\0\r\n]/.test(commitMessage)) {
		throw new HttpError(400, "提交信息需为 1–200 字的单行文本");
	}
	const status = await getGitStatus();
	if (status.syncEnabled) {
		throw new HttpError(409, "ENABLE_CONTENT_SYNC 不是 false，已拒绝发布");
	}
	if (status.branch !== "main") {
		throw new HttpError(409, "当前不在 main 分支，已拒绝发布");
	}
	if (status.contentChanges.length === 0) {
		throw new HttpError(409, "没有文章、文章图片或旅行微调改动");
	}

	const build = await runBuild();
	if (build.code !== 0) {
		return {
			ok: false,
			stage: "build",
			build,
			files: status.contentChanges,
		};
	}

	const files = status.contentChanges.map((item) => item.path);
	await runGit(["add", "-A", "--", ...files], 60000);
	const temp = path.join(
		os.tmpdir(),
		`aigo-admin-commit-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.txt`,
	);
	let commit;
	try {
		await fsp.writeFile(temp, `${commitMessage}\n`, "utf8");
		await runGit(["commit", "-F", temp, "--", ...files], 60000);
		commit = (
			await runGit(["rev-parse", "--short", "HEAD"])
		).stdout;
	} finally {
		await fsp.unlink(temp).catch(() => {});
	}

	try {
		const push = await runGit(["push", "origin", "main"], 120000);
		return {
			ok: true,
			stage: "pushed",
			commit,
			build,
			push,
			files,
			productionUrl: PRODUCTION_URL,
		};
	} catch (error) {
		return {
			ok: false,
			stage: "push",
			commit,
			build,
			files,
			error: error instanceof Error ? error.message : String(error),
		};
	}
}

/* ───────────────────────── API ───────────────────────── */

async function handleApi(req, res, url) {
	const pathname = url.pathname;
	const method = req.method || "GET";
	const mutating = !["GET", "HEAD"].includes(method);

	if (pathname === "/api/session" && method === "GET") {
		sendJson(res, 200, {
			ok: true,
			token: TOKEN,
			productionUrl: PRODUCTION_URL,
			blogUrl: BLOG_URL,
			syncEnabled: syncEnabled(),
		});
		return;
	}

	assertToken(req);
	if (mutating) assertWriteOrigin(req);

	if (pathname === "/api/posts" && method === "GET") {
		sendJson(res, 200, { ok: true, posts: await listPosts() });
		return;
	}

	if (pathname === "/api/post" && method === "GET") {
		const file = url.searchParams.get("file") || "";
		sendJson(res, 200, { ok: true, post: await readPost(file) });
		return;
	}

	if (pathname === "/api/posts" && method === "POST") {
		assertSyncDisabled();
		const body = await readJson(req);
		const slug = String(body.slug || "").trim();
		if (!SLUG_RE.test(slug) || slug.length > 80) {
			throw new HttpError(400, "slug 只能是小写字母、数字和连字符");
		}
		const file = `${slug}.md`;
		const abs = path.join(POSTS_DIR, file);
		try {
			await fsp.access(abs);
			throw new HttpError(409, "同名文章已经存在");
		} catch (error) {
			if (error instanceof HttpError) throw error;
			if (error?.code !== "ENOENT") throw error;
		}
		const frontmatter = normalizeIncomingFrontmatter(body.frontmatter, {
			published: today(),
			description: "",
			image: "",
			tags: [],
			category: "",
			lang: "zh_CN",
			draft: true,
			pinned: false,
			comment: true,
		});
		await writePost(file, frontmatter, body.body);
		sendJson(res, 201, { ok: true, post: await readPost(file) });
		return;
	}

	if (pathname === "/api/post" && method === "PUT") {
		assertSyncDisabled();
		const body = await readJson(req);
		const file = String(body.file || "");
		const existing = await readPost(file);
		const frontmatter = normalizeIncomingFrontmatter(
			body.frontmatter,
			existing.frontmatter,
		);
		await writePost(file, frontmatter, body.body);
		sendJson(res, 200, { ok: true, post: await readPost(file) });
		return;
	}

	if (pathname === "/api/post" && method === "DELETE") {
		assertSyncDisabled();
		const body = await readJson(req);
		const { rel, abs } = safePostRelative(body.file);
		await fsp.mkdir(TRASH_DIR, { recursive: true });
		const stamp = new Date()
			.toISOString()
			.replace(/[:.]/g, "-")
			.slice(0, 19);
		const trashName = `${stamp}-${path.basename(abs)}`;
		const trashPath = path.join(TRASH_DIR, trashName);
		try {
			await fsp.rename(abs, trashPath);
		} catch (error) {
			if (error?.code === "EXDEV") {
				await fsp.copyFile(abs, trashPath);
				await fsp.unlink(abs);
			} else {
				throw error;
			}
		}
		sendJson(res, 200, {
			ok: true,
			file: rel,
			trash: path.relative(ROOT, trashPath).replace(/\\/g, "/"),
		});
		return;
	}

	if (pathname === "/api/upload" && method === "POST") {
		assertSyncDisabled();
		const body = await readJson(req, MAX_UPLOAD_BODY);
		const uploaded = await saveUpload(body);
		sendJson(res, 200, { ok: true, ...uploaded });
		return;
	}

	if (pathname === "/api/travel" && method === "GET") {
		sendJson(res, 200, {
			ok: true,
			places: await readTravelPlaces(),
		});
		return;
	}

	if (pathname === "/api/travel" && method === "PUT") {
		assertSyncDisabled();
		const body = await readJson(req);
		const places = await updateTravelCities(body.places);
		sendJson(res, 200, { ok: true, places });
		return;
	}

	if (pathname === "/api/publish/status" && method === "GET") {
		sendJson(res, 200, { ok: true, status: await getGitStatus() });
		return;
	}

	if (pathname === "/api/build" && method === "POST") {
		assertSyncDisabled();
		if (busy) throw new HttpError(409, "已有构建或发布任务在运行");
		busy = true;
		try {
			const build = await runBuild();
			sendJson(res, 200, { ok: build.code === 0, build });
		} finally {
			busy = false;
		}
		return;
	}

	if (pathname === "/api/publish" && method === "POST") {
		assertSyncDisabled();
		if (busy) throw new HttpError(409, "已有构建或发布任务在运行");
		busy = true;
		try {
			const body = await readJson(req);
			const result = await publish(body);
			sendJson(res, result.ok ? 200 : 422, result);
		} finally {
			busy = false;
		}
		return;
	}

	throw new HttpError(404, "Not found");
}

/* ───────────────────────── 静态文件 ───────────────────────── */

const MIME = {
	".html": "text/html; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".ico": "image/x-icon",
	".woff2": "font/woff2",
};

async function serveStatic(req, res, url) {
	if (!["GET", "HEAD"].includes(req.method || "GET")) {
		throw new HttpError(405, "Method not allowed");
	}
	let file;
	const pathname = url.pathname;
	if (pathname === "/" || pathname === "/index.html") {
		file = path.join(ADMIN_PUBLIC, "index.html");
	} else if (pathname === "/styles.css" || pathname === "/app.js") {
		file = path.join(ADMIN_PUBLIC, pathname.slice(1));
	} else if (pathname === "/vendor/marked.umd.js") {
		file = MARKED_FILE;
	} else if (pathname.startsWith("/assets/")) {
		file = safeResolve(
			path.join(PUBLIC_DIR, "assets"),
			pathname.slice("/assets/".length),
		);
	} else if (pathname.startsWith("/images/")) {
		file = safeResolve(
			path.join(PUBLIC_DIR, "images"),
			pathname.slice("/images/".length),
		);
	} else if (pathname.startsWith("/favicon/")) {
		file = safeResolve(
			path.join(PUBLIC_DIR, "favicon"),
			pathname.slice("/favicon/".length),
		);
	} else {
		throw new HttpError(404, "Not found");
	}

	let stat;
	try {
		stat = await fsp.stat(file);
	} catch {
		throw new HttpError(404, "Not found");
	}
	if (!stat.isFile()) throw new HttpError(404, "Not found");

	res.writeHead(200, {
		"Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
		"Content-Length": stat.size,
		"Cache-Control": "no-store",
		"X-Content-Type-Options": "nosniff",
		"X-Frame-Options": "DENY",
		"Referrer-Policy": "no-referrer",
		"Cross-Origin-Resource-Policy": "same-origin",
	});
	if (req.method === "HEAD") {
		res.end();
		return;
	}
	createReadStream(file).pipe(res);
}

/* ───────────────────────── 服务器 ───────────────────────── */

async function handler(req, res) {
	try {
		if (!isLoopback(req.socket.remoteAddress)) {
			throw new HttpError(403, "Forbidden");
		}
		assertHost(req);
		const url = new URL(
			req.url || "/",
			`http://${HOST}:${PORT}`,
		);
		if (url.pathname.startsWith("/api/")) {
			await handleApi(req, res, url);
		} else {
			await serveStatic(req, res, url);
		}
	} catch (error) {
		const status = error instanceof HttpError ? error.status : 500;
		if (!(error instanceof HttpError)) {
			console.error("[admin]", error);
		}
		if (!res.headersSent) {
			sendJson(res, status, {
				ok: false,
				error:
					error instanceof Error
						? error.message
						: "服务器内部错误",
			});
		} else {
			res.end();
		}
	}
}

async function main() {
	await fsp.mkdir(IMAGES_DIR, { recursive: true });
	await fsp.mkdir(TRASH_DIR, { recursive: true });
	const server = http.createServer(handler);
	server.on("error", (error) => {
		console.error(`[admin] 无法监听 ${HOST}:${PORT}:`, error.message);
		process.exitCode = 1;
	});
	server.listen(PORT, HOST, () => {
		console.log(`\n  AIGO Studio 已启动`);
		console.log(`  管理台  http://${HOST}:${PORT}/`);
		console.log(`  博客    ${BLOG_URL}/`);
		console.log(`  生产站  ${PRODUCTION_URL}`);
		console.log(`\n  只监听本机，Ctrl+C 退出。\n`);
	});
	process.on("SIGINT", () => {
		server.close(() => process.exit(0));
	});
	process.on("SIGTERM", () => {
		server.close(() => process.exit(0));
	});
}

main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
