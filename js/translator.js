
/* =========================================================
   SOVT TRANSLATOR ENGINE
   V1.8
   Language-Aware Dictionary + SOVT API + SOVT AI
========================================================= */

class TranslatorEngine {

    constructor(
        dictionaryUrl = "/Data/ITACHI_DICTIONARY.tsv",
        apiUrl = "https://sovt-api.sovdix.workers.dev/api/translate",
        config = {}
    ) {
        this.dictionaryUrl = dictionaryUrl;
        this.apiUrl = apiUrl;

        this.timeout = config.timeout || 20000;

        this.getAuthToken =
            config.getAuthToken || this.defaultAuthToken;

        this.dictionary = new Map();
        this.cache = new Map();

        this.loaded = false;
        this.loading = null;

        this.supportedLanguages = [
            "ar", "en", "zh", "es", "fr", "de", "ja"
        ];
    }

    /* =====================================================
       FIREBASE AUTH TOKEN
    ===================================================== */

    async defaultAuthToken() {

        if (
            window.SOVTFirebase &&
            typeof window.SOVTFirebase.getIdToken === "function"
        ) {
            return await window.SOVTFirebase.getIdToken();
        }

        if (
            window.SOVT_AUTH &&
            typeof window.SOVT_AUTH.getIdToken === "function"
        ) {
            return await window.SOVT_AUTH.getIdToken();
        }

        if (
            window.firebase &&
            typeof window.firebase.auth === "function"
        ) {
            const user = window.firebase.auth().currentUser;

            if (!user) return null;

            return await user.getIdToken();
        }

        return null;
    }

    /* =====================================================
       LOAD DICTIONARY
    ===================================================== */

    async load() {

        if (this.loaded) return true;

        if (this.loading) return this.loading;

        this.loading = (async () => {

            try {

                const response = await fetch(
                    this.dictionaryUrl,
                    { cache: "no-cache" }
                );

                if (!response.ok) {
                    throw new Error(
                        "Failed to load SOVT dictionary."
                    );
                }

                const text = await response.text();

                this.parseTSV(text);

                this.loaded = true;

                console.log(
                    "SOVT Dictionary Loaded:",
                    this.dictionary.size
                );

                return true;

            } finally {

                this.loading = null;

            }

        })();

        return this.loading;
    }

    /* =====================================================
       NORMALIZE
    ===================================================== */

    normalize(text) {

        if (typeof text !== "string") return "";

        let value = text
            .replace(/^\uFEFF/, "")
            .trim()
            .replace(/\s+/g, " ");

        value = value
            .replace(/[إأآٱ]/g, "ا")
            .replace(/ى/g, "ي")
            .replace(/ؤ/g, "و")
            .replace(/ئ/g, "ي");

        value = value.replace(
            /[\u064B-\u065F\u0670]/g,
            ""
        );

        value = value.replace(/ـ+/g, "");

        value = value.replace(
            /([\u0621-\u064A])\1{2,}/g,
            "$1$1"
        );

        value = value.replace(
            /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~،؛؟«»“”‘’…]+/g,
            " "
        );

        return value
            .replace(/\s+/g, " ")
            .trim()
            .toLowerCase();
    }

    /* =====================================================
       DETECT LANGUAGE
    ===================================================== */

    detectLanguage(text) {

        if (/[\u0600-\u06FF]/.test(text)) {
            return "ar";
        }

        return "en";
    }

    /* =====================================================
       CHECK DICTIONARY LANGUAGE SUPPORT
    ===================================================== */

    canUseDictionary(source, target, text) {

        const actualSource =
            source === "auto"
                ? this.detectLanguage(text)
                : source;

        // القاموس الحالي عربي ↔ إنجليزي فقط.
        return (
            (actualSource === "ar" && target === "en") ||
            (actualSource === "en" && target === "ar")
        );
    }

    /* =====================================================
       PARSE TSV
    ===================================================== */

    parseTSV(text) {

        const lines = text.split(/\r?\n/);

        for (const line of lines) {

            if (!line.trim()) continue;

            const separator = line.indexOf("\t");

            if (separator === -1) continue;

            const source = line
                .slice(0, separator)
                .trim();

            const target = line
                .slice(separator + 1)
                .trim();

            if (!source || !target) continue;

            const key = this.normalize(source);

            if (!this.dictionary.has(key)) {
                this.dictionary.set(key, new Set());
            }

            this.dictionary.get(key).add(target);
        }
    }

    /* =====================================================
       EXACT SEARCH
    ===================================================== */

    findExact(text) {

        const key = this.normalize(text);

        const results = this.dictionary.get(key);

        if (!results) return [];

        return Array.from(results);
    }

    /* =====================================================
       SCORE
    ===================================================== */

    scoreTranslation(original, candidate, options = {}) {

        const originalNormalized = this.normalize(original);

        const candidateNormalized = this.normalize(candidate);

        let score = 0;

        if (originalNormalized === candidateNormalized) {
            score += 1000;
        }

        const originalWords = originalNormalized
            .split(" ")
            .filter(Boolean);

        const candidateWords = candidateNormalized
            .split(" ")
            .filter(Boolean);

        if (originalWords.length === candidateWords.length) {
            score += 100;
        }

        score += Math.min(candidateWords.length * 10, 100);

        if (options.target === "ar") {

            if (/[\u0600-\u06FF]/.test(candidate)) {
                score += 30;
            } else {
                score -= 100;
            }

        }

        if (options.target === "en") {

            if (/^[\x00-\x7F]+$/.test(candidate)) {
                score += 30;
            } else {
                score -= 100;
            }

        }

        return score;
    }

    /* =====================================================
       CHOOSE BEST
    ===================================================== */

    chooseBest(original, translations, options = {}) {

        if (
            !Array.isArray(translations) ||
            !translations.length
        ) {
            return null;
        }

        const scored = translations.map(translation => ({

            translation,

            score: this.scoreTranslation(
                original,
                translation,
                options
            )

        }));

        scored.sort((a, b) => b.score - a.score);

        return scored[0];
    }

    /* =====================================================
       LANGUAGE VALIDATION
    ===================================================== */

    validateLanguages(source, target) {

        if (
            source !== "auto" &&
            !this.supportedLanguages.includes(source)
        ) {
            throw new Error(
                "Unsupported source language: " + source
            );
        }

        if (!this.supportedLanguages.includes(target)) {
            throw new Error(
                "Unsupported target language: " + target
            );
        }

        if (source === target) {
            throw new Error(
                "Source and target languages are identical."
            );
        }

        return true;
    }

    /* =====================================================
       SOVT API TRANSLATION
    ===================================================== */

    async apiTranslate(text, source, target) {

        if (!this.apiUrl) {
            throw new Error(
                "SOVT API URL is not configured."
            );
        }

        const token = await this.getAuthToken();

        if (!token) {
            throw new Error(
                "LOGIN_REQUIRED: Please sign in to use SOVT AI."
            );
        }

        const controller = new AbortController();

        const timeoutId = setTimeout(
            () => controller.abort(),
            this.timeout
        );

        try {

            const response = await fetch(this.apiUrl, {

                method: "POST",

                headers: {
                    "Content-Type": "application/json",
                    "Authorization": "Bearer " + token
                },

                body: JSON.stringify({
                    text,
                    source,
                    target
                }),

                signal: controller.signal

            });

            const data = await response.json();

            if (!response.ok) {

                throw new Error(
                    data?.error ||
                    data?.message ||
                    "SOVT API request failed: " + response.status
                );

            }

            if (
                !data ||
                data.success !== true ||
                typeof data.translation !== "string" ||
                !data.translation.trim()
            ) {

                throw new Error(
                    data?.error ||
                    data?.message ||
                    "Invalid SOVT API response."
                );

            }

            return data;

        } catch (error) {

            if (error.name === "AbortError") {
                throw new Error(
                    "SOVT API request timed out."
                );
            }

            throw error;

        } finally {

            clearTimeout(timeoutId);

        }
    }

    /* =====================================================
       MAIN TRANSLATION
    ===================================================== */

    async translate(text, options = {}) {

        if (
            typeof text !== "string" ||
            !text.trim()
        ) {

            return {
                success: false,
                type: "invalid_input",
                translations: []
            };

        }

        const source = options.source || "auto";
        const target = options.target || "en";

        try {

            this.validateLanguages(source, target);

        } catch (error) {

            return {
                success: false,
                type: "invalid_language",
                translations: [],
                error: error.message
            };

        }

        /* LOAD DICTIONARY */

        try {

            await this.load();

        } catch (error) {

            console.error(
                "SOVT Dictionary Error:",
                error
            );

            return {
                success: false,
                type: "dictionary_error",
                translations: [],
                error: error.message
            };

        }

        /* CACHE KEY */

        const cacheKey = [
            this.normalize(text),
            source,
            target
        ].join("::");

        /* 1. CACHE */

        if (this.cache.has(cacheKey)) {

            const cached = this.cache.get(cacheKey);

            return {
                ...cached,
                cached: true,
                source: "cache"
            };

        }

        /* 2. LOCAL DICTIONARY */

        if (this.canUseDictionary(source, target, text)) {

            const localTranslations = this.findExact(text);

            if (localTranslations.length) {

                const best = this.chooseBest(
                    text,
                    localTranslations,
                    { source, target }
                );

                if (best) {

                    const result = {

                        success: true,
                        type: "exact",
                        translations: [best.translation],
                        score: best.score,

                        source: "dictionary",
                        provider: "SOVT_DICTIONARY",
                        translationSource: "dictionary",

                        api: false,
                        cached: false

                    };

                    this.cache.set(cacheKey, result);

                    return result;
                }
            }
        }

        /* 3. SOVT API + SOVT AI */

        try {

            const apiResult = await this.apiTranslate(
                text,
                source,
                target
            );

            const translation = apiResult.translation.trim();

            const result = {

                success: true,

                type:
                    apiResult.type === "exact"
                        ? "exact"
                        : "external",

                translations: [translation],

                source: "api",

                provider:
                    apiResult.provider || "SOVT_API",

                translationSource:
                    apiResult.translationSource ||
                    apiResult.provider ||
                    "api",

                validation: apiResult.validation || null,

                dictionary: apiResult.dictionary || null,

                api: true,

                cached: apiResult.cached === true

            };

            this.cache.set(cacheKey, result);

            return result;

        } catch (error) {

            console.error(
                "SOVT API Translation Error:",
                error
            );

            return {

                success: false,
                type: "api_error",
                translations: [],
                source: "api",
                api: true,
                error: error.message

            };

        }
    }

    /* =====================================================
       CLEAR CACHE
    ===================================================== */

    clearCache() {

        this.cache.clear();

        return true;
    }

    /* =====================================================
       DICTIONARY SIZE
    ===================================================== */

    getSize() {

        return this.dictionary.size;
    }

}

/* =========================================================
   GLOBAL ENGINE
========================================================= */

const translator = new TranslatorEngine(

    "/Data/ITACHI_DICTIONARY.tsv",

    "https://sovt-api.sovdix.workers.dev/api/translate",

    {
        timeout: 20000
    }

);

window.TranslatorEngine = TranslatorEngine;
window.translator = translator;

/* =========================================================
   AUTO LOAD
========================================================= */

document.addEventListener(
    "DOMContentLoaded",

    async function () {

        try {

            await translator.load();

            console.log(
                "SOVT Translator Ready."
            );

            console.log(
                "Dictionary entries:",
                translator.getSize()
            );

            console.log(
                "SOVT API:",
                translator.apiUrl
            );

            console.log(
                "Supported AI Languages:",
                translator.supportedLanguages
            );

        } catch (error) {

            console.error(
                "SOVT startup error:",
                error
            );

        }

    }
);
