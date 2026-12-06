#!/usr/bin/env node
/**
 * 从 pic/ 导入旅行相册。
 *
 * 目录结构：
 *   pic/云南/大理/xxx.jpg
 *   pic/山东/青岛/xxx.jpg
 *
 * 输出：
 *   public/images/travel/<slug>/<序号>.webp
 *   src/data/travel-albums.ts
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const PIC_DIR = path.join(ROOT, "pic");
const OUT_ROOT = path.join(ROOT, "public", "images", "travel");
const DATA_FILE = path.join(ROOT, "src", "data", "travel-albums.ts");

const FOLDERS = {
	云南: "yunnan",
	广东: "guangdong",
	香港: "hongkong",
	江西: "jiangxi",
	浙江: "zhejiang",
	上海: "shanghai",
	江苏: "jiangsu",
	山东: "shandong",
	北京: "beijing",
	日本: "japan",
};

const IMAGE_RE = /\.(jpe?g|png|webp|avif)$/i;

async function walk(dir) {
	const entries = await fs.readdir(dir, { withFileTypes: true });
	const files = [];
	for (const entry of entries) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			files.push(...(await walk(full)));
		} else if (IMAGE_RE.test(entry.name)) {
			files.push(full);
		}
	}
	return files.sort((a, b) =>
		a.localeCompare(b, "zh-CN", { numeric: true }),
	);
}

async function main() {
	const data = {};
	let total = 0;
	let totalBytes = 0;

	for (const [folder, slug] of Object.entries(FOLDERS)) {
		const sourceDir = path.join(PIC_DIR, folder);
		const files = await walk(sourceDir);
		const outDir = path.join(OUT_ROOT, slug);
		await fs.rm(outDir, { recursive: true, force: true });
		await fs.mkdir(outDir, { recursive: true });

		const urls = [];
		for (const [index, file] of files.entries()) {
			const name = `${String(index + 1).padStart(2, "0")}.webp`;
			const target = path.join(outDir, name);
			try {
				const info = await sharp(file)
					.rotate()
					.resize({
						width: 1200,
						height: 1200,
						fit: "inside",
						withoutEnlargement: true,
					})
					.webp({ quality: 80, effort: 4 })
					.toFile(target);
				urls.push(`/images/travel/${slug}/${name}`);
				total += 1;
				totalBytes += info.size;
			} catch (error) {
				console.warn(`[skip] ${path.relative(ROOT, file)}: ${error.message}`);
			}
		}
		data[slug] = urls;
		console.log(`${folder} -> ${slug}: ${urls.length}/${files.length}`);
	}

	const lines = [
		"// 由 scripts/import-travel-photos.mjs 生成，请勿手动编辑。",
		"export const travelAlbumImages: Record<string, string[]> = {",
	];
	for (const [slug, urls] of Object.entries(data)) {
		lines.push(`\t${JSON.stringify(slug)}: [`);
		for (const url of urls) {
			lines.push(`\t\t${JSON.stringify(url)},`);
		}
		lines.push("\t],");
	}
	lines.push("};", "");
	await fs.writeFile(DATA_FILE, lines.join("\n"), "utf8");
	console.log(
		`\n${total} photos, ${(totalBytes / 1024 / 1024).toFixed(1)} MB WebP`,
	);
}

main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
