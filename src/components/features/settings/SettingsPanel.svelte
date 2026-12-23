<script lang="ts">
import {
	WALLPAPER_BANNER,
	WALLPAPER_FULLSCREEN,
	WALLPAPER_NONE,
	WALLPAPER_OVERLAY,
} from "@constants/constants";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import Icon from "@iconify/svelte";
import {
	getDefaultBannerTitleEnabled,
	getDefaultHue,
	getDefaultOverlayBlur,
	getDefaultOverlayCardOpacity,
	getDefaultOverlayOpacity,
	getDefaultSakuraEnabled,
	getDefaultUltrawidePostLayout,
	getDefaultWavesEnabled,
	getHue,
	getStoredBannerTitleEnabled,
	getStoredOverlayBlur,
	getStoredOverlayCardOpacity,
	getStoredOverlayOpacity,
	getStoredSakuraEnabled,
	getStoredThemePack,
	getStoredUltrawidePostLayout,
	getStoredWallpaperMode,
	getStoredWavesEnabled,
	setBannerTitleEnabled,
	setHue,
	setOverlayBlur,
	setOverlayCardOpacity,
	setOverlayOpacity,
	setSakuraEnabled,
	setThemePack,
	setUltrawidePostLayout,
	setWallpaperMode,
	setWavesEnabled,
	type ThemePack,
} from "@utils/setting-utils";
import { onMount } from "svelte";
import { fullscreenWallpaperConfig, sakuraConfig, siteConfig } from "@/config";

import type { WALLPAPER_MODE } from "@/types/config";

let { className = "" }: { className?: string } = $props();

type LayoutMode = "list" | "grid";

const showThemeColor = !siteConfig.themeColor.fixed;
const allowLayoutSwitch =
	(siteConfig.postListLayout.enable ?? false) &&
	siteConfig.postListLayout.allowSwitch;
const defaultLayout = siteConfig.postListLayout.defaultMode as LayoutMode;
const defaultWallpaperMode = siteConfig.wallpaperMode.defaultMode;

const overlaySwitchable =
	fullscreenWallpaperConfig.overlay?.switchable ?? false;
const isOverlayOpacitySwitchable =
	typeof overlaySwitchable === "object"
		? (overlaySwitchable.opacity ?? false)
		: overlaySwitchable;
const isOverlayBlurSwitchable =
	typeof overlaySwitchable === "object"
		? (overlaySwitchable.blur ?? false)
		: overlaySwitchable;
const isOverlayCardOpacitySwitchable =
	typeof overlaySwitchable === "object"
		? (overlaySwitchable.cardOpacity ?? false)
		: overlaySwitchable;

const hasOverlaySettings =
	isOverlayOpacitySwitchable ||
	isOverlayBlurSwitchable ||
	isOverlayCardOpacitySwitchable;

const isWavesSwitchable =
	(siteConfig.banner?.waves?.enable ?? false) &&
	(siteConfig.banner?.waves?.switchable ?? false);
const isBannerTitleSwitchable =
	(siteConfig.banner?.homeText?.enable ?? false) &&
	(siteConfig.banner?.homeText?.switchable ?? false);
const hasBannerSettings = isWavesSwitchable || isBannerTitleSwitchable;

const isSakuraSwitchable =
	sakuraConfig.enable && (sakuraConfig.switchable ?? false);

const isUltrawidePostLayoutSwitchable =
	siteConfig.ultrawidePostLayout?.allowSwitch ?? true;

const showModeValue = siteConfig.wallpaperMode.showModeSwitchOnMobile;
let isMobile = $state(false);

const isWallpaperModeSwitchable = $derived(
	(showModeValue === "both" ||
		(showModeValue === "mobile" && isMobile) ||
		(showModeValue === "desktop" && !isMobile)) &&
		(fullscreenWallpaperConfig.enable ?? false) &&
		(fullscreenWallpaperConfig.switchable ?? false),
);

const hasAnyContent = $derived(
	true ||
		showThemeColor ||
		isWallpaperModeSwitchable ||
		allowLayoutSwitch ||
		hasOverlaySettings ||
		hasBannerSettings ||
		isSakuraSwitchable ||
		isUltrawidePostLayoutSwitchable,
);

const themePackOptions: {
	id: ThemePack;
	name: string;
	hint: string;
}[] = [
	{
		id: "default",
		name: i18n(I18nKey.themePackDefault),
		hint: i18n(I18nKey.themePackDefaultHint),
	},
	{
		id: "kivotos",
		name: i18n(I18nKey.themePackKivotos),
		hint: i18n(I18nKey.themePackKivotosHint),
	},
	{
		id: "bauhaus",
		name: i18n(I18nKey.themePackBauhaus),
		hint: i18n(I18nKey.themePackBauhausHint),
	},
];

let themePack = $state<ThemePack>("default");

function selectThemePack(pack: ThemePack) {
	themePack = pack;
	setThemePack(pack);
}

let hue = $state(getHue());
const defaultHue = getDefaultHue();
let wallpaperMode = $state(defaultWallpaperMode as WALLPAPER_MODE);
let currentLayout = $state(defaultLayout);
let overlayOpacity = $state(getDefaultOverlayOpacity());
const defaultOverlayOpacity = getDefaultOverlayOpacity();
let overlayBlur = $state(getDefaultOverlayBlur());
const defaultOverlayBlur = getDefaultOverlayBlur();
let overlayCardOpacity = $state(getDefaultOverlayCardOpacity());
const defaultOverlayCardOpacity = getDefaultOverlayCardOpacity();
let wavesEnabled = $state(getDefaultWavesEnabled());
const defaultWavesEnabled = getDefaultWavesEnabled();
let bannerTitleEnabled = $state(getDefaultBannerTitleEnabled());
const defaultBannerTitleEnabled = getDefaultBannerTitleEnabled();
let sakuraEnabled = $state(getDefaultSakuraEnabled());
const defaultSakuraEnabled = getDefaultSakuraEnabled();
let ultrawidePostLayout = $state(getDefaultUltrawidePostLayout());

let overlaySettingsIsDefault = $derived(
	(!isOverlayOpacitySwitchable || overlayOpacity === defaultOverlayOpacity) &&
		(!isOverlayBlurSwitchable || overlayBlur === defaultOverlayBlur) &&
		(!isOverlayCardOpacitySwitchable ||
			overlayCardOpacity === defaultOverlayCardOpacity),
);

let bannerSettingsIsDefault = $derived(
	(!isBannerTitleSwitchable ||
		bannerTitleEnabled === defaultBannerTitleEnabled) &&
		(!isWavesSwitchable || wavesEnabled === defaultWavesEnabled),
);

function resetHue() {
	hue = defaultHue;
	requestAnimationFrame(refreshAllRangeProgress);
}

function resetWallpaperMode() {
	wallpaperMode = defaultWallpaperMode as WALLPAPER_MODE;
	setWallpaperMode(defaultWallpaperMode as WALLPAPER_MODE);
}

function resetLayout() {
	currentLayout = defaultLayout;
	localStorage.removeItem("postListLayout");
	sessionStorage.removeItem("postListLayout");
	const event = new CustomEvent("layoutChange", {
		detail: { layout: defaultLayout },
	});
	window.dispatchEvent(event);
}

function resetOverlaySettings() {
	if (isOverlayOpacitySwitchable && overlayOpacity !== defaultOverlayOpacity) {
		overlayOpacity = defaultOverlayOpacity;
		setOverlayOpacity(defaultOverlayOpacity);
	}
	if (isOverlayBlurSwitchable && overlayBlur !== defaultOverlayBlur) {
		overlayBlur = defaultOverlayBlur;
		setOverlayBlur(defaultOverlayBlur);
	}
	if (
		isOverlayCardOpacitySwitchable &&
		overlayCardOpacity !== defaultOverlayCardOpacity
	) {
		overlayCardOpacity = defaultOverlayCardOpacity;
		setOverlayCardOpacity(defaultOverlayCardOpacity);
	}
	requestAnimationFrame(refreshAllRangeProgress);
}

function resetBannerSettings() {
	if (
		isBannerTitleSwitchable &&
		bannerTitleEnabled !== defaultBannerTitleEnabled
	) {
		bannerTitleEnabled = defaultBannerTitleEnabled;
		setBannerTitleEnabled(defaultBannerTitleEnabled);
	}
	if (isWavesSwitchable && wavesEnabled !== defaultWavesEnabled) {
		wavesEnabled = defaultWavesEnabled;
		setWavesEnabled(defaultWavesEnabled);
	}
}

function toggleWavesEnabled() {
	wavesEnabled = !wavesEnabled;
	setWavesEnabled(wavesEnabled);
}

function toggleBannerTitleEnabled() {
	bannerTitleEnabled = !bannerTitleEnabled;
	setBannerTitleEnabled(bannerTitleEnabled);
}

function toggleSakuraEnabled() {
	sakuraEnabled = !sakuraEnabled;
	setSakuraEnabled(sakuraEnabled);
}

function toggleUltrawidePostLayout() {
	ultrawidePostLayout = !ultrawidePostLayout;
	setUltrawidePostLayout(ultrawidePostLayout);
}

function switchWallpaperMode(newMode: WALLPAPER_MODE) {
	wallpaperMode = newMode;
	setWallpaperMode(newMode);
	if (newMode === WALLPAPER_OVERLAY) {
		requestAnimationFrame(refreshAllRangeProgress);
	}
}

function switchLayout() {
	currentLayout = currentLayout === "list" ? "grid" : "list";
	localStorage.setItem("postListLayout", currentLayout);
	sessionStorage.setItem("postListLayout", currentLayout);
	const event = new CustomEvent("layoutChange", {
		detail: { layout: currentLayout },
	});
	window.dispatchEvent(event);
}

function updateRangeProgress(input: HTMLInputElement) {
	const min = Number(input.min || 0);
	const max = Number(input.max || 100);
	const value = Number(input.value || 0);
	const progress = ((value - min) * 100) / (max - min || 1);
	input.style.setProperty(
		"--range-progress",
		`${Math.min(100, Math.max(0, progress))}%`,
	);
}

function refreshAllRangeProgress() {
	const panel = document.getElementById("display-setting");
	if (!panel) return;
	const rangeInputs = Array.from(
		panel.querySelectorAll('input[type="range"]'),
	) as HTMLInputElement[];
	rangeInputs.forEach(updateRangeProgress);
}

function checkMobile() {
	isMobile = window.innerWidth <= 768;
}

onMount(() => {
	themePack = getStoredThemePack();
	wallpaperMode = getStoredWallpaperMode();
	overlayOpacity = getStoredOverlayOpacity();
	overlayBlur = getStoredOverlayBlur();
	overlayCardOpacity = getStoredOverlayCardOpacity();
	wavesEnabled = getStoredWavesEnabled();
	bannerTitleEnabled = getStoredBannerTitleEnabled();
	sakuraEnabled = getStoredSakuraEnabled();
	ultrawidePostLayout = getStoredUltrawidePostLayout();

	const savedLayout = siteConfig.postListLayout?.enable
		? sessionStorage.getItem("postListLayout") ||
			localStorage.getItem("postListLayout")
		: null;
	if (savedLayout === "list" || savedLayout === "grid") {
		currentLayout = savedLayout;
	}

	refreshAllRangeProgress();
	checkMobile();
	window.addEventListener("resize", checkMobile);

	const panel = document.getElementById("display-setting");
	let handleRangeInput: ((event: Event) => void) | undefined;
	if (panel) {
		handleRangeInput = (event: Event) => {
			const target = event.target;
			if (target instanceof HTMLInputElement && target.type === "range") {
				updateRangeProgress(target);
			}
		};
		panel.addEventListener("input", handleRangeInput);
	}

	return () => {
		window.removeEventListener("resize", checkMobile);
		if (panel && handleRangeInput) {
			panel.removeEventListener("input", handleRangeInput);
		}
	};
});

$effect(() => {
	if (hue || hue === 0) {
		setHue(hue);
	}
});

$effect(() => {
	if (wallpaperMode === WALLPAPER_OVERLAY) {
		if (isOverlayOpacitySwitchable) setOverlayOpacity(overlayOpacity);
		if (isOverlayBlurSwitchable) setOverlayBlur(overlayBlur);
		if (isOverlayCardOpacitySwitchable)
			setOverlayCardOpacity(overlayCardOpacity);
	}
});
</script>

{#if hasAnyContent}
<div
	id="display-setting"
	class="float-panel float-panel-closed absolute transition-all w-80 right-4 px-4 py-2"
	class:list={[className]}
>
	<div class="mt-2 mb-2">
		<div
			class="flex gap-2 font-bold text-lg text-neutral-900 dark:text-neutral-100 transition relative ml-3 mb-2
			before:w-1 before:h-4 before:rounded-md before:bg-(--primary)
			before:absolute before:-left-3 before:top-1/2 before:-translate-y-1/2"
		>
			{i18n(I18nKey.settingsThemePack)}
		</div>
		<div class="pack-picker" role="group" aria-label={i18n(I18nKey.settingsThemePack)}>
			{#each themePackOptions as option (option.id)}
				<button
					type="button"
					class="pack-option"
					class:is-active={themePack === option.id}
					aria-pressed={themePack === option.id}
					onclick={() => selectThemePack(option.id)}
				>
					<span class="pack-swatch pack-swatch-{option.id}" aria-hidden="true">
						<i></i><i></i><i></i>
					</span>
					<span class="pack-text">
						<strong>{option.name}</strong>
						<small>{option.hint}</small>
					</span>
					{#if themePack === option.id}
						<Icon icon="material-symbols:check-circle" class="pack-check" />
					{/if}
				</button>
			{/each}
		</div>
	</div>

	{#if showThemeColor}
		<div class="mt-2 mb-2">
			<div class="flex flex-row gap-2 mb-2 items-center justify-between">
				<div
					class="flex gap-2 font-bold text-lg text-neutral-900 dark:text-neutral-100 transition relative ml-3
					before:w-1 before:h-4 before:rounded-md before:bg-(--primary)
					before:absolute before:-left-3 before:top-1/2 before:-translate-y-1/2"
				>
					{i18n(I18nKey.settingsThemeColor)}
					<button
						aria-label="Reset to Default"
						class="btn-regular w-7 h-7 rounded-md active:scale-90"
						class:opacity-0={hue === defaultHue}
						class:pointer-events-none={hue === defaultHue}
						onclick={resetHue}
					>
						<div class="text-(--btn-content)">
							<Icon icon="material-symbols:refresh" class="text-[0.875rem]" />
						</div>
					</button>
				</div>
				<div class="flex gap-1">
					<div
						class="transition bg-(--btn-regular-bg) w-10 h-7 flex justify-center
						font-bold text-sm items-center text-(--btn-content)"
					>
						{hue}
					</div>
				</div>
			</div>
			<div class="w-full h-6 px-1 bg-[oklch(0.80_0.10_0)] dark:bg-[oklch(0.70_0.10_0)] rounded select-none">
				<input
					aria-label={i18n(I18nKey.settingsThemeColor)}
					type="range"
					min="0"
					max="360"
					bind:value={hue}
					class="slider"
					id="colorSlider"
					step="5"
					style="width: 100%"
				/>
			</div>
		</div>
	{/if}

	{#if isWallpaperModeSwitchable}
		<div class="mt-2 mb-2">
			<div
				class="flex gap-2 font-bold text-lg text-neutral-900 dark:text-neutral-100 transition relative ml-3 mb-2
				before:w-1 before:h-4 before:rounded-md before:bg-(--primary)
				before:absolute before:-left-3 before:top-1/2 before:-translate-y-1/2"
			>
				{i18n(I18nKey.settingsWallpaper)}
				<button
					aria-label="Reset to Default"
					class="btn-regular w-7 h-7 rounded-md active:scale-90"
					class:opacity-0={wallpaperMode === defaultWallpaperMode}
					class:pointer-events-none={wallpaperMode === defaultWallpaperMode}
					onclick={resetWallpaperMode}
				>
					<div class="text-(--btn-content)">
						<Icon icon="material-symbols:refresh" class="text-[0.875rem]" />
					</div>
				</button>
			</div>
			<div class="space-y-1">
				<button
					class="w-full btn-regular rounded-md py-2 px-3 flex items-center gap-3 text-left active:scale-95 transition-all relative overflow-hidden"
					class:opacity-60={wallpaperMode !== WALLPAPER_BANNER}
					class:bg-(--btn-regular-bg-hover)={wallpaperMode === WALLPAPER_BANNER}
					onclick={() => switchWallpaperMode(WALLPAPER_BANNER)}
				>
					<Icon icon="material-symbols:image-outline" class="text-[1.25rem] shrink-0" />
					<span class="text-sm flex-1">{i18n(I18nKey.wallpaperBanner)}</span>
					{#if wallpaperMode === WALLPAPER_BANNER}
						<Icon icon="material-symbols:check-circle" class="text-[1rem] shrink-0 text-(--primary)" />
					{/if}
				</button>
				<button
					class="w-full btn-regular rounded-md py-2 px-3 flex items-center gap-3 text-left active:scale-95 transition-all relative overflow-hidden"
					class:opacity-60={wallpaperMode !== WALLPAPER_FULLSCREEN}
					class:bg-(--btn-regular-bg-hover)={wallpaperMode === WALLPAPER_FULLSCREEN}
					onclick={() => switchWallpaperMode(WALLPAPER_FULLSCREEN)}
				>
					<Icon icon="material-symbols:wallpaper" class="text-[1.25rem] shrink-0" />
					<span class="text-sm flex-1">{i18n(I18nKey.wallpaperFullscreen)}</span>
					{#if wallpaperMode === WALLPAPER_FULLSCREEN}
						<Icon icon="material-symbols:check-circle" class="text-[1rem] shrink-0 text-(--primary)" />
					{/if}
				</button>
				<button
					class="w-full btn-regular rounded-md py-2 px-3 flex items-center gap-3 text-left active:scale-95 transition-all relative overflow-hidden"
					class:opacity-60={wallpaperMode !== WALLPAPER_OVERLAY}
					class:bg-(--btn-regular-bg-hover)={wallpaperMode === WALLPAPER_OVERLAY}
					onclick={() => switchWallpaperMode(WALLPAPER_OVERLAY)}
				>
					<Icon icon="material-symbols:full-coverage-outline-rounded" class="text-[1.25rem] shrink-0" />
					<span class="text-sm flex-1">{i18n(I18nKey.wallpaperOverlay)}</span>
					{#if wallpaperMode === WALLPAPER_OVERLAY}
						<Icon icon="material-symbols:check-circle" class="text-[1rem] shrink-0 text-(--primary)" />
					{/if}
				</button>
				<button
					class="w-full btn-regular rounded-md py-2 px-3 flex items-center gap-3 text-left active:scale-95 transition-all relative overflow-hidden"
					class:opacity-60={wallpaperMode !== WALLPAPER_NONE}
					class:bg-(--btn-regular-bg-hover)={wallpaperMode === WALLPAPER_NONE}
					onclick={() => switchWallpaperMode(WALLPAPER_NONE)}
				>
					<Icon icon="material-symbols:hide-image-outline" class="text-[1.25rem] shrink-0" />
					<span class="text-sm flex-1">{i18n(I18nKey.wallpaperNone)}</span>
					{#if wallpaperMode === WALLPAPER_NONE}
						<Icon icon="material-symbols:check-circle" class="text-[1rem] shrink-0 text-(--primary)" />
					{/if}
				</button>
			</div>
		</div>
	{/if}

	{#if isSakuraSwitchable}
		<div class="mt-2 mb-2">
			<div
				class="flex gap-2 font-bold text-lg text-neutral-900 dark:text-neutral-100 transition relative ml-3 mb-2
				before:w-1 before:h-4 before:rounded-md before:bg-(--primary)
				before:absolute before:-left-3 before:top-1/2 before:-translate-y-1/2"
			>
				{i18n(I18nKey.effectsSettings)}
			</div>
			<div class="space-y-1">
				<button
					class="w-full btn-regular rounded-md py-2 px-3 flex items-center gap-3 text-left active:scale-95 transition-all relative overflow-hidden"
					class:bg-(--btn-regular-bg-hover)={sakuraEnabled}
					onclick={toggleSakuraEnabled}
				>
					<Icon icon="material-symbols:spa-outline-rounded" class="text-[1.25rem] shrink-0" />
					<span class="text-sm flex-1">{i18n(I18nKey.sakuraEffect)}</span>
					<div class="w-10 h-5 rounded-full transition-all duration-200 relative"
						class:bg-(--primary)={sakuraEnabled}
						class:bg-(--btn-regular-bg-active)={!sakuraEnabled}>
						<div class="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all duration-200"
							class:left-0.5={!sakuraEnabled}
							class:left-5={sakuraEnabled}></div>
					</div>
				</button>
			</div>
		</div>
	{/if}

	{#if wallpaperMode === WALLPAPER_OVERLAY && hasOverlaySettings}
		<div class="mt-2 mb-2">
			<div
				class="flex gap-2 font-bold text-lg text-neutral-900 dark:text-neutral-100 transition relative ml-3 mb-2
				before:w-1 before:h-4 before:rounded-md before:bg-(--primary)
				before:absolute before:-left-3 before:top-1/2 before:-translate-y-1/2"
			>
				{i18n(I18nKey.settingsWallpaperEffects)}
				<button
					aria-label="Reset to Default"
					class="btn-regular w-7 h-7 rounded-md active:scale-90"
					class:opacity-0={overlaySettingsIsDefault}
					class:pointer-events-none={overlaySettingsIsDefault}
					onclick={resetOverlaySettings}
				>
					<div class="text-(--btn-content)">
						<Icon icon="material-symbols:refresh" class="text-[0.875rem]" />
					</div>
				</button>
			</div>
			<div class="space-y-2">
				{#if isOverlayOpacitySwitchable}
					<div class="rounded-md bg-(--btn-regular-bg) p-2">
						<div class="flex items-center justify-between mb-1">
							<span class="text-sm font-medium text-(--btn-content) opacity-80">{i18n(I18nKey.overlayOpacity)}</span>
							<span class="text-xs text-(--btn-content)">{Math.round(overlayOpacity * 100)}%</span>
						</div>
						<input
							aria-label={i18n(I18nKey.overlayOpacity)}
							type="range"
							min="20"
							max="100"
							step="1"
							value={Math.round(overlayOpacity * 100)}
							oninput={(e) => (overlayOpacity = Number((e.currentTarget as HTMLInputElement).value) / 100)}
							class="slider w-full"
						/>
					</div>
				{/if}
				{#if isOverlayBlurSwitchable}
					<div class="rounded-md bg-(--btn-regular-bg) p-2">
						<div class="flex items-center justify-between mb-1">
							<span class="text-sm font-medium text-(--btn-content) opacity-80">{i18n(I18nKey.overlayBlur)}</span>
							<span class="text-xs text-(--btn-content)">{overlayBlur.toFixed(1)}px</span>
						</div>
						<input
							aria-label={i18n(I18nKey.overlayBlur)}
							type="range"
							min="0"
							max="12"
							step="0.5"
							bind:value={overlayBlur}
							class="slider w-full"
						/>
					</div>
				{/if}
				{#if isOverlayCardOpacitySwitchable}
					<div class="rounded-md bg-(--btn-regular-bg) p-2">
						<div class="flex items-center justify-between mb-1">
							<span class="text-sm font-medium text-(--btn-content) opacity-80">{i18n(I18nKey.overlayCardOpacity)}</span>
							<span class="text-xs text-(--btn-content)">{Math.round(overlayCardOpacity * 100)}%</span>
						</div>
						<input
							aria-label={i18n(I18nKey.overlayCardOpacity)}
							type="range"
							min="20"
							max="100"
							step="1"
							value={Math.round(overlayCardOpacity * 100)}
							oninput={(e) => (overlayCardOpacity = Number((e.currentTarget as HTMLInputElement).value) / 100)}
							class="slider w-full"
						/>
					</div>
				{/if}
			</div>
		</div>
	{/if}

	{#if (wallpaperMode === WALLPAPER_BANNER || wallpaperMode === WALLPAPER_FULLSCREEN) && hasBannerSettings}
		<div class="mt-2 mb-2">
			<div
				class="flex gap-2 font-bold text-lg text-neutral-900 dark:text-neutral-100 transition relative ml-3 mb-2
				before:w-1 before:h-4 before:rounded-md before:bg-(--primary)
				before:absolute before:-left-3 before:top-1/2 before:-translate-y-1/2"
			>
				{i18n(I18nKey.settingsBanner)}
				<button
					aria-label="Reset to Default"
					class="btn-regular w-7 h-7 rounded-md active:scale-90"
					class:opacity-0={bannerSettingsIsDefault}
					class:pointer-events-none={bannerSettingsIsDefault}
					onclick={resetBannerSettings}
				>
					<div class="text-(--btn-content)">
						<Icon icon="material-symbols:refresh" class="text-[0.875rem]" />
					</div>
				</button>
			</div>
			<div class="space-y-1">
				{#if isBannerTitleSwitchable}
				<button
					class="w-full btn-regular rounded-md py-2 px-3 flex items-center gap-3 text-left active:scale-95 transition-all relative overflow-hidden"
					class:bg-(--btn-regular-bg-hover)={bannerTitleEnabled}
					onclick={toggleBannerTitleEnabled}
				>
					<Icon icon="material-symbols:titlecase-rounded" class="text-[1.25rem] shrink-0" />
					<span class="text-sm flex-1">{i18n(I18nKey.bannerTitle)}</span>
					<div class="w-10 h-5 rounded-full transition-all duration-200 relative"
						class:bg-(--primary)={bannerTitleEnabled}
						class:bg-(--btn-regular-bg-active)={!bannerTitleEnabled}>
						<div class="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all duration-200"
							class:left-0.5={!bannerTitleEnabled}
							class:left-5={bannerTitleEnabled}></div>
					</div>
				</button>
				{/if}
				{#if isWavesSwitchable}
				<button
					class="w-full btn-regular rounded-md py-2 px-3 flex items-center gap-3 text-left active:scale-95 transition-all relative overflow-hidden"
					class:bg-(--btn-regular-bg-hover)={wavesEnabled}
					onclick={toggleWavesEnabled}
				>
					<Icon icon="material-symbols:airwave-rounded" class="text-[1.25rem] shrink-0" />
					<span class="text-sm flex-1">{i18n(I18nKey.wavesAnimation)}</span>
					<div class="w-10 h-5 rounded-full transition-all duration-200 relative"
						class:bg-(--primary)={wavesEnabled}
						class:bg-(--btn-regular-bg-active)={!wavesEnabled}>
						<div class="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all duration-200"
							class:left-0.5={!wavesEnabled}
							class:left-5={wavesEnabled}></div>
					</div>
				</button>
				{/if}
			</div>
		</div>
	{/if}

	{#if allowLayoutSwitch}
		<div class="mt-2 mb-2">
			<div
				class="flex gap-2 font-bold text-lg text-neutral-900 dark:text-neutral-100 transition relative ml-3 mb-2
				before:w-1 before:h-4 before:rounded-md before:bg-(--primary)
				before:absolute before:-left-3 before:top-1/2 before:-translate-y-1/2"
			>
				{i18n(I18nKey.settingsLayout)}
				<button
					aria-label="Reset to Default"
					class="btn-regular w-7 h-7 rounded-md active:scale-90"
					class:opacity-0={currentLayout === defaultLayout}
					class:pointer-events-none={currentLayout === defaultLayout}
					onclick={resetLayout}
				>
					<div class="text-(--btn-content)">
						<Icon icon="material-symbols:refresh" class="text-[0.875rem]" />
					</div>
				</button>
			</div>
			<div class="flex gap-2">
				<button
					aria-label={i18n(I18nKey.postListLayoutList)}
					class="flex-1 btn-regular rounded-md py-2 px-3 flex items-center justify-center gap-2 active:scale-95 transition-all relative overflow-hidden"
					class:opacity-60={currentLayout !== "list"}
					class:bg-(--btn-regular-bg-hover)={currentLayout === "list"}
					onclick={switchLayout}
				>
					<svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
						<path d="M4 6h16v2H4zm0 5h16v2H4zm0 5h16v2H4z" />
					</svg>
					<span class="text-xs font-medium">{i18n(I18nKey.postListLayoutList)}</span>
					{#if currentLayout === "list"}
						<Icon icon="material-symbols:check-circle" class="text-[1rem] shrink-0 text-(--primary)" />
					{/if}
				</button>
				<button
					aria-label={i18n(I18nKey.postListLayoutGrid)}
					class="flex-1 btn-regular rounded-md py-2 px-3 flex items-center justify-center gap-2 active:scale-95 transition-all relative overflow-hidden"
					class:opacity-60={currentLayout !== "grid"}
					class:bg-(--btn-regular-bg-hover)={currentLayout === "grid"}
					onclick={switchLayout}
				>
					<svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
						<path d="M3 3h7v7H3V3zm0 11h7v7H3v-7zm11-11h7v7h-7V3zm0 11h7v7h-7v-7z" />
					</svg>
					<span class="text-xs font-medium">{i18n(I18nKey.postListLayoutGrid)}</span>
					{#if currentLayout === "grid"}
						<Icon icon="material-symbols:check-circle" class="text-[1rem] shrink-0 text-(--primary)" />
					{/if}
				</button>
			</div>
		</div>
	{/if}

	{#if isUltrawidePostLayoutSwitchable}
		<div class="mt-2 mb-2">
			<div
				class="flex gap-2 font-bold text-lg text-neutral-900 dark:text-neutral-100 transition relative ml-3 mb-2
				before:w-1 before:h-4 before:rounded-md before:bg-(--primary)
				before:absolute before:-left-3 before:top-1/2 before:-translate-y-1/2"
			>
				{i18n(I18nKey.settingsFeatures)}
			</div>
			<div class="space-y-1">
				<button
					class="w-full btn-regular rounded-md py-2 px-3 flex items-center gap-3 text-left active:scale-95 transition-all relative overflow-hidden"
					class:bg-(--btn-regular-bg-hover)={ultrawidePostLayout}
					onclick={toggleUltrawidePostLayout}
				>
					<Icon icon="material-symbols:width-wide-outline" class="text-[1.25rem] shrink-0" />
					<span class="flex-1">
						<span class="block text-sm">{i18n(I18nKey.ultrawidePostLayout)}</span>
						<span class="block text-xs opacity-60">{i18n(I18nKey.ultrawidePostLayoutHint)}</span>
					</span>
					<div class="w-10 h-5 rounded-full transition-all duration-200 relative"
						class:bg-(--primary)={ultrawidePostLayout}
						class:bg-(--btn-regular-bg-active)={!ultrawidePostLayout}>
						<div class="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all duration-200"
							class:left-0.5={!ultrawidePostLayout}
							class:left-5={ultrawidePostLayout}></div>
					</div>
				</button>
			</div>
		</div>
	{/if}
</div>
{/if}

<style>
	.pack-picker {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}

	.pack-option {
		display: flex;
		align-items: center;
		gap: 0.65rem;
		width: 100%;
		padding: 0.45rem 0.55rem;
		border: 1.5px solid transparent;
		border-radius: 0.5rem;
		background: var(--btn-regular-bg);
		color: var(--btn-content);
		text-align: left;
		cursor: pointer;
		transition: background 0.18s ease, border-color 0.18s ease, transform 0.18s ease;
	}

	.pack-option:hover {
		background: var(--btn-regular-bg-hover);
		transform: translateX(1px);
	}

	.pack-option.is-active {
		border-color: var(--primary);
		background: var(--btn-regular-bg-hover);
	}

	.pack-swatch {
		position: relative;
		flex: none;
		width: 2.7rem;
		height: 1.9rem;
		overflow: hidden;
		border: 1px solid rgba(0, 0, 0, 0.08);
		border-radius: 0.32rem;
	}

	.pack-swatch i {
		position: absolute;
		display: block;
	}

	.pack-swatch-default {
		background: linear-gradient(135deg, #d9efff, #ffffff 52%, #ffe2ef);
	}

	.pack-swatch-default i:nth-child(1) {
		top: 0.3rem;
		left: 0.35rem;
		width: 0.75rem;
		height: 0.75rem;
		border-radius: 50%;
		background: #6fb6ff;
		box-shadow: 0 0.1rem 0.35rem rgba(56, 119, 214, 0.35);
	}

	.pack-swatch-default i:nth-child(2) {
		right: 0.3rem;
		bottom: 0.3rem;
		width: 1rem;
		height: 0.3rem;
		border-radius: 99px;
		background: #ff9ec4;
	}

	.pack-swatch-default i:nth-child(3) {
		right: 0.35rem;
		top: 0.28rem;
		width: 0.32rem;
		height: 0.32rem;
		border-radius: 50%;
		background: #ffd166;
	}

	.pack-swatch-kivotos {
		background: #eaf6ff;
	}

	.pack-swatch-kivotos i:nth-child(1) {
		top: -22%;
		left: -8%;
		width: 58%;
		height: 144%;
		background: #1e9bf0;
		transform: skewX(-18deg);
	}

	.pack-swatch-kivotos i:nth-child(2) {
		right: 0.28rem;
		top: 0.26rem;
		width: 0.42rem;
		height: 0.42rem;
		background: #ffc93c;
		transform: skewX(-12deg);
	}

	.pack-swatch-kivotos i:nth-child(3) {
		right: 0.36rem;
		bottom: 0.28rem;
		width: 0.9rem;
		height: 0.3rem;
		border-radius: 99px;
		background: #ff6b9e;
		transform: skewX(-18deg);
	}

	.pack-swatch-bauhaus {
		background: #f2e9d8;
	}

	.pack-swatch-bauhaus i:nth-child(1) {
		top: 0.18rem;
		left: 0.26rem;
		width: 0.86rem;
		height: 0.86rem;
		border-radius: 50%;
		background: #d7261e;
	}

	.pack-swatch-bauhaus i:nth-child(2) {
		top: 0.24rem;
		right: 0.24rem;
		width: 0.72rem;
		height: 0.9rem;
		background: #1f4e9a;
	}

	.pack-swatch-bauhaus i:nth-child(3) {
		left: 0.3rem;
		bottom: 0.2rem;
		width: 0;
		height: 0;
		border-left: 0.42rem solid transparent;
		border-right: 0.42rem solid transparent;
		border-bottom: 0.62rem solid #f2b705;
	}

	.pack-text {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 0.08rem;
		min-width: 0;
	}

	.pack-text strong {
		font-size: 0.82rem;
		font-weight: 700;
		line-height: 1.25;
	}

	.pack-text small {
		overflow: hidden;
		color: var(--content-meta);
		font-size: 0.64rem;
		line-height: 1.3;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.pack-check {
		flex: none;
		color: var(--primary);
		font-size: 1rem;
	}

	#display-setting input[type="range"] {
		-webkit-appearance: none;
		appearance: none;
		height: 1.5rem;
		border-radius: 0.375rem;
		background-image: linear-gradient(90deg, var(--primary) 0 var(--range-progress, 50%), hsla(var(--hue), 22%, 28%, 0.18) var(--range-progress, 50%) 100%);
		cursor: pointer;
		transition: background-image 0.15s ease-in-out;
	}

	#display-setting input[type="range"]::-webkit-slider-thumb {
		-webkit-appearance: none;
		height: 0;
		width: 0;
		border: 0;
		border-radius: 0;
		background: transparent;
		box-shadow: none;
	}

	#display-setting input[type="range"]::-moz-range-thumb {
		height: 0;
		width: 0;
		border: 0;
		border-radius: 0;
		background: transparent;
		box-shadow: none;
	}

	#display-setting #colorSlider {
		border-radius: 0;
		background-image: var(--color-selection-bar);
		transition: background-image 0.15s ease-in-out;
	}

	#display-setting #colorSlider::-webkit-slider-thumb {
		-webkit-appearance: none;
		height: 1rem;
		width: 0.5rem;
		border-radius: 0.125rem;
		background: rgba(255, 255, 255, 0.7);
		box-shadow: none;
	}

	#display-setting #colorSlider::-webkit-slider-thumb:hover {
		background: rgba(255, 255, 255, 0.8);
	}

	#display-setting #colorSlider::-webkit-slider-thumb:active {
		background: rgba(255, 255, 255, 0.6);
	}

	#display-setting #colorSlider::-moz-range-thumb {
		height: 1rem;
		width: 0.5rem;
		border-radius: 0.125rem;
		border-width: 0;
		background: rgba(255, 255, 255, 0.7);
		box-shadow: none;
	}

	#display-setting #colorSlider::-moz-range-thumb:hover {
		background: rgba(255, 255, 255, 0.8);
	}

	#display-setting #colorSlider::-moz-range-thumb:active {
		background: rgba(255, 255, 255, 0.6);
	}
</style>
