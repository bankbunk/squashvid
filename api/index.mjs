var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __commonJS = (cb, mod) => function __require2() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/@vercel/functions/headers.js
var require_headers = __commonJS({
  "node_modules/@vercel/functions/headers.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var headers_exports = {};
    __export(headers_exports, {
      CITY_HEADER_NAME: () => CITY_HEADER_NAME,
      COUNTRY_HEADER_NAME: () => COUNTRY_HEADER_NAME,
      EMOJI_FLAG_UNICODE_STARTING_POSITION: () => EMOJI_FLAG_UNICODE_STARTING_POSITION,
      IP_HEADER_NAME: () => IP_HEADER_NAME,
      LATITUDE_HEADER_NAME: () => LATITUDE_HEADER_NAME,
      LONGITUDE_HEADER_NAME: () => LONGITUDE_HEADER_NAME,
      POSTAL_CODE_HEADER_NAME: () => POSTAL_CODE_HEADER_NAME,
      REGION_HEADER_NAME: () => REGION_HEADER_NAME,
      REQUEST_ID_HEADER_NAME: () => REQUEST_ID_HEADER_NAME,
      geolocation: () => geolocation2,
      ipAddress: () => ipAddress2
    });
    module.exports = __toCommonJS(headers_exports);
    var CITY_HEADER_NAME = "x-vercel-ip-city";
    var COUNTRY_HEADER_NAME = "x-vercel-ip-country";
    var IP_HEADER_NAME = "x-real-ip";
    var LATITUDE_HEADER_NAME = "x-vercel-ip-latitude";
    var LONGITUDE_HEADER_NAME = "x-vercel-ip-longitude";
    var REGION_HEADER_NAME = "x-vercel-ip-country-region";
    var POSTAL_CODE_HEADER_NAME = "x-vercel-ip-postal-code";
    var REQUEST_ID_HEADER_NAME = "x-vercel-id";
    var EMOJI_FLAG_UNICODE_STARTING_POSITION = 127397;
    function getHeader(headers, key) {
      return headers.get(key) ?? void 0;
    }
    function hasRequestHeaders(input) {
      return "headers" in input && typeof input.headers?.get === "function";
    }
    function getHeaderWithDecode(request, key) {
      const header = getHeader(request.headers, key);
      return header ? decodeURIComponent(header) : void 0;
    }
    function getFlag(countryCode) {
      const regex = new RegExp("^[A-Z]{2}$").test(countryCode);
      if (!countryCode || !regex)
        return void 0;
      return String.fromCodePoint(
        ...countryCode.split("").map((char) => EMOJI_FLAG_UNICODE_STARTING_POSITION + char.charCodeAt(0))
      );
    }
    function ipAddress2(input) {
      const headers = hasRequestHeaders(input) ? input.headers : input;
      return getHeader(headers, IP_HEADER_NAME);
    }
    function getRegionFromRequestId(requestId) {
      if (!requestId) {
        return "dev1";
      }
      return requestId.split(":")[0];
    }
    function geolocation2(request) {
      return {
        // city name may be encoded to support multi-byte characters
        city: getHeaderWithDecode(request, CITY_HEADER_NAME),
        country: getHeader(request.headers, COUNTRY_HEADER_NAME),
        flag: getFlag(getHeader(request.headers, COUNTRY_HEADER_NAME)),
        countryRegion: getHeader(request.headers, REGION_HEADER_NAME),
        region: getRegionFromRequestId(
          getHeader(request.headers, REQUEST_ID_HEADER_NAME)
        ),
        latitude: getHeader(request.headers, LATITUDE_HEADER_NAME),
        longitude: getHeader(request.headers, LONGITUDE_HEADER_NAME),
        postalCode: getHeader(request.headers, POSTAL_CODE_HEADER_NAME)
      };
    }
  }
});

// node_modules/@vercel/functions/get-env.js
var require_get_env = __commonJS({
  "node_modules/@vercel/functions/get-env.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var get_env_exports = {};
    __export(get_env_exports, {
      getEnv: () => getEnv3
    });
    module.exports = __toCommonJS(get_env_exports);
    var getEnv3 = (env = process.env) => ({
      /**
       * An indicator to show that System Environment Variables have been exposed to your project's Deployments.
       * @example "1"
       */
      VERCEL: get(env, "VERCEL"),
      /**
       * An indicator that the code is running in a Continuous Integration environment.
       * @example "1"
       */
      CI: get(env, "CI"),
      /**
       * The Environment that the app is deployed and running on.
       * @example "production"
       */
      VERCEL_ENV: get(env, "VERCEL_ENV"),
      /**
       * The domain name of the generated deployment URL. The value does not include the protocol scheme https://.
       * NOTE: This Variable cannot be used in conjunction with Standard Deployment Protection.
       * @example "*.vercel.app"
       */
      VERCEL_URL: get(env, "VERCEL_URL"),
      /**
       * The domain name of the generated Git branch URL. The value does not include the protocol scheme https://.
       * @example "*-git-*.vercel.app"
       */
      VERCEL_BRANCH_URL: get(env, "VERCEL_BRANCH_URL"),
      /**
       * A production domain name of the project. This is useful to reliably generate links that point to production such as OG-image URLs.
       * The value does not include the protocol scheme https://.
       * @example "myproject.vercel.app"
       */
      VERCEL_PROJECT_PRODUCTION_URL: get(env, "VERCEL_PROJECT_PRODUCTION_URL"),
      /**
       * The ID of the Region where the app is running.
       *
       * Possible values:
       * - arn1 (Stockholm, Sweden)
       * - bom1 (Mumbai, India)
       * - cdg1 (Paris, France)
       * - cle1 (Cleveland, USA)
       * - cpt1 (Cape Town, South Africa)
       * - dub1 (Dublin, Ireland)
       * - fra1 (Frankfurt, Germany)
       * - gru1 (São Paulo, Brazil)
       * - hkg1 (Hong Kong)
       * - hnd1 (Tokyo, Japan)
       * - iad1 (Washington, D.C., USA)
       * - icn1 (Seoul, South Korea)
       * - kix1 (Osaka, Japan)
       * - lhr1 (London, United Kingdom)
       * - pdx1 (Portland, USA)
       * - sfo1 (San Francisco, USA)
       * - sin1 (Singapore)
       * - syd1 (Sydney, Australia)
       * - dev1 (Development Region)
       *
       * @example "iad1"
       */
      VERCEL_REGION: get(env, "VERCEL_REGION"),
      /**
       * The unique identifier for the deployment, which can be used to implement Skew Protection.
       * @example "dpl_7Gw5ZMBpQA8h9GF832KGp7nwbuh3"
       */
      VERCEL_DEPLOYMENT_ID: get(env, "VERCEL_DEPLOYMENT_ID"),
      /**
       * When Skew Protection is enabled in Project Settings, this value is set to 1.
       * @example "1"
       */
      VERCEL_SKEW_PROTECTION_ENABLED: get(env, "VERCEL_SKEW_PROTECTION_ENABLED"),
      /**
       * The Protection Bypass for Automation value, if the secret has been generated in the project's Deployment Protection settings.
       */
      VERCEL_AUTOMATION_BYPASS_SECRET: get(env, "VERCEL_AUTOMATION_BYPASS_SECRET"),
      /**
       * The Git Provider the deployment is triggered from.
       * @example "github"
       */
      VERCEL_GIT_PROVIDER: get(env, "VERCEL_GIT_PROVIDER"),
      /**
       * The origin repository the deployment is triggered from.
       * @example "my-site"
       */
      VERCEL_GIT_REPO_SLUG: get(env, "VERCEL_GIT_REPO_SLUG"),
      /**
       * The account that owns the repository the deployment is triggered from.
       * @example "acme"
       */
      VERCEL_GIT_REPO_OWNER: get(env, "VERCEL_GIT_REPO_OWNER"),
      /**
       * The ID of the repository the deployment is triggered from.
       * @example "117716146"
       */
      VERCEL_GIT_REPO_ID: get(env, "VERCEL_GIT_REPO_ID"),
      /**
       * The git branch of the commit the deployment was triggered by.
       * @example "improve-about-page"
       */
      VERCEL_GIT_COMMIT_REF: get(env, "VERCEL_GIT_COMMIT_REF"),
      /**
       * The git SHA of the commit the deployment was triggered by.
       * @example "fa1eade47b73733d6312d5abfad33ce9e4068081"
       */
      VERCEL_GIT_COMMIT_SHA: get(env, "VERCEL_GIT_COMMIT_SHA"),
      /**
       * The message attached to the commit the deployment was triggered by.
       * @example "Update about page"
       */
      VERCEL_GIT_COMMIT_MESSAGE: get(env, "VERCEL_GIT_COMMIT_MESSAGE"),
      /**
       * The username attached to the author of the commit that the project was deployed by.
       * @example "johndoe"
       */
      VERCEL_GIT_COMMIT_AUTHOR_LOGIN: get(env, "VERCEL_GIT_COMMIT_AUTHOR_LOGIN"),
      /**
       * The name attached to the author of the commit that the project was deployed by.
       * @example "John Doe"
       */
      VERCEL_GIT_COMMIT_AUTHOR_NAME: get(env, "VERCEL_GIT_COMMIT_AUTHOR_NAME"),
      /**
       * The git SHA of the last successful deployment for the project and branch.
       * NOTE: This Variable is only exposed when an Ignored Build Step is provided.
       * @example "fa1eade47b73733d6312d5abfad33ce9e4068080"
       */
      VERCEL_GIT_PREVIOUS_SHA: get(env, "VERCEL_GIT_PREVIOUS_SHA"),
      /**
       * The pull request id the deployment was triggered by. If a deployment is created on a branch before a pull request is made, this value will be an empty string.
       * @example "23"
       */
      VERCEL_GIT_PULL_REQUEST_ID: get(env, "VERCEL_GIT_PULL_REQUEST_ID")
    });
    var get = (env, key) => {
      const value = env[key];
      return value === "" ? void 0 : value;
    };
  }
});

// node_modules/@vercel/functions/get-context.js
var require_get_context = __commonJS({
  "node_modules/@vercel/functions/get-context.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var get_context_exports = {};
    __export(get_context_exports, {
      SYMBOL_FOR_REQ_CONTEXT: () => SYMBOL_FOR_REQ_CONTEXT,
      getContext: () => getContext2
    });
    module.exports = __toCommonJS(get_context_exports);
    var SYMBOL_FOR_REQ_CONTEXT = Symbol.for("@vercel/request-context");
    function getContext2() {
      const fromSymbol = globalThis;
      return fromSymbol[SYMBOL_FOR_REQ_CONTEXT]?.get?.() ?? {};
    }
  }
});

// node_modules/@vercel/functions/deadline.js
var require_deadline = __commonJS({
  "node_modules/@vercel/functions/deadline.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var deadline_exports = {};
    __export(deadline_exports, {
      getDeadline: () => getDeadline2
    });
    module.exports = __toCommonJS(deadline_exports);
    var import_get_context = require_get_context();
    function getDeadline2() {
      const deadline = (0, import_get_context.getContext)().deadline;
      if (deadline === void 0) {
        return void 0;
      }
      const date = new Date(deadline);
      if (isNaN(date.getTime())) {
        return void 0;
      }
      return date;
    }
  }
});

// node_modules/@vercel/functions/wait-until.js
var require_wait_until = __commonJS({
  "node_modules/@vercel/functions/wait-until.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var wait_until_exports = {};
    __export(wait_until_exports, {
      waitUntil: () => waitUntil2
    });
    module.exports = __toCommonJS(wait_until_exports);
    var import_get_context = require_get_context();
    var waitUntil2 = (promise) => {
      if (promise === null || typeof promise !== "object" || typeof promise.then !== "function") {
        throw new TypeError(
          `waitUntil can only be called with a Promise, got ${typeof promise}`
        );
      }
      return (0, import_get_context.getContext)().waitUntil?.(promise);
    };
  }
});

// node_modules/@vercel/functions/metric.js
var require_metric = __commonJS({
  "node_modules/@vercel/functions/metric.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var metric_exports = {};
    __export(metric_exports, {
      metric: () => metric2
    });
    module.exports = __toCommonJS(metric_exports);
    var RUSTY_RUNTIME_IPC_SYMBOL = Symbol.for("@vercel/rusty-runtime-ipc");
    var PIPE_BUF = 4096;
    var DROP_METRIC_ERRORS = /* @__PURE__ */ new Set([
      // The FIFO does not exist.
      "ENOENT",
      // The FIFO has no reader.
      "ENXIO",
      "EPIPE",
      // The pipe is full.
      "EAGAIN"
    ]);
    function metric2(name, value, tags) {
      const ipc = globalThis[RUSTY_RUNTIME_IPC_SYMBOL];
      if (ipc?.sendMetric) {
        ipc.sendMetric(name, value, tags);
        return;
      }
      writeToFifo(name, value, tags);
    }
    function writeToFifo(name, value, tags) {
      const path = globalThis.process?.env?.VERCEL_CUSTOM_METRICS_PATH;
      if (!path) {
        return;
      }
      const line = new TextEncoder().encode(
        `${JSON.stringify({ name, value, tags })}
`
      );
      if (line.byteLength > PIPE_BUF) {
        throw new RangeError(
          `metric(): "${name}" is ${line.byteLength} bytes as a JSON line. The limit in a daemon is ${PIPE_BUF} bytes.`
        );
      }
      const fs = loadFs();
      if (!fs) {
        return;
      }
      try {
        const fd = fs.openSync(
          path,
          fs.constants.O_WRONLY | fs.constants.O_NONBLOCK
        );
        try {
          fs.writeSync(fd, line);
        } finally {
          fs.closeSync(fd);
        }
      } catch (err) {
        if (!DROP_METRIC_ERRORS.has(err.code ?? "")) {
          throw err;
        }
      }
    }
    function loadFs() {
      try {
        return globalThis.process.getBuiltinModule?.("node:fs");
      } catch {
        return void 0;
      }
    }
  }
});

// node_modules/@vercel/functions/middleware.js
var require_middleware = __commonJS({
  "node_modules/@vercel/functions/middleware.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var middleware_exports = {};
    __export(middleware_exports, {
      next: () => next2,
      rewrite: () => rewrite2
    });
    module.exports = __toCommonJS(middleware_exports);
    function handleMiddlewareField(init, headers) {
      if (init?.request?.headers) {
        if (!(init.request.headers instanceof Headers)) {
          throw new Error("request.headers must be an instance of Headers");
        }
        const keys = [];
        for (const [key, value] of init.request.headers) {
          headers.set("x-middleware-request-" + key, value);
          keys.push(key);
        }
        headers.set("x-middleware-override-headers", keys.join(","));
      }
    }
    function rewrite2(destination, init) {
      const headers = new Headers(init?.headers ?? {});
      headers.set("x-middleware-rewrite", String(destination));
      handleMiddlewareField(init, headers);
      return new Response(null, {
        ...init,
        headers
      });
    }
    function next2(init) {
      const headers = new Headers(init?.headers ?? {});
      headers.set("x-middleware-next", "1");
      handleMiddlewareField(init, headers);
      return new Response(null, {
        ...init,
        headers
      });
    }
  }
});

// node_modules/@vercel/functions/cache/in-memory-cache.js
var require_in_memory_cache = __commonJS({
  "node_modules/@vercel/functions/cache/in-memory-cache.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var in_memory_cache_exports = {};
    __export(in_memory_cache_exports, {
      InMemoryCache: () => InMemoryCache
    });
    module.exports = __toCommonJS(in_memory_cache_exports);
    var InMemoryCache = class {
      constructor() {
        this.cache = {};
      }
      async get(key) {
        const entry = this.cache[key];
        if (entry) {
          if (entry.ttl && entry.lastModified + entry.ttl * 1e3 < Date.now()) {
            await this.delete(key);
            return null;
          }
          return JSON.parse(entry.value);
        }
        return null;
      }
      async set(key, value, options) {
        const serialized = JSON.stringify(value ?? null);
        this.cache[key] = {
          value: serialized,
          lastModified: Date.now(),
          ttl: options?.ttl,
          tags: new Set(options?.tags || [])
        };
      }
      async delete(key) {
        delete this.cache[key];
      }
      async expireTag(tag) {
        const tags = Array.isArray(tag) ? tag : [tag];
        for (const key in this.cache) {
          if (Object.prototype.hasOwnProperty.call(this.cache, key)) {
            const entry = this.cache[key];
            if (tags.some((t) => entry.tags.has(t))) {
              delete this.cache[key];
            }
          }
        }
      }
    };
  }
});

// node_modules/@vercel/functions/cache/build-client.js
var require_build_client = __commonJS({
  "node_modules/@vercel/functions/cache/build-client.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var build_client_exports = {};
    __export(build_client_exports, {
      BuildCache: () => BuildCache
    });
    module.exports = __toCommonJS(build_client_exports);
    var import_index = require_cache();
    var BuildCache = class {
      constructor({
        endpoint,
        headers,
        onError,
        timeout = 500
      }) {
        this.get = async (key) => {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), this.timeout);
          try {
            const res = await fetch(`${this.endpoint}${key}`, {
              headers: this.headers,
              method: "GET",
              signal: controller.signal
            });
            if (res.status === 404) {
              clearTimeout(timeoutId);
              return null;
            }
            if (res.status === 200) {
              const cacheState = res.headers.get(
                import_index.HEADERS_VERCEL_CACHE_STATE
              );
              if (cacheState !== import_index.PkgCacheState.Fresh) {
                res.body?.cancel?.();
                clearTimeout(timeoutId);
                return null;
              }
              const result = await res.json();
              clearTimeout(timeoutId);
              return result;
            } else {
              clearTimeout(timeoutId);
              throw new Error(`Failed to get cache: ${res.statusText}`);
            }
          } catch (error) {
            clearTimeout(timeoutId);
            if (error.name === "AbortError") {
              const timeoutError = new Error(
                `Cache request timed out after ${this.timeout}ms`
              );
              timeoutError.stack = error.stack;
              this.onError?.(timeoutError);
            } else {
              this.onError?.(error);
            }
            return null;
          }
        };
        this.set = async (key, value, options) => {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), this.timeout);
          try {
            const optionalHeaders = {};
            if (options?.ttl) {
              optionalHeaders[import_index.HEADERS_VERCEL_REVALIDATE] = options.ttl.toString();
            }
            if (options?.tags && options.tags.length > 0) {
              optionalHeaders[import_index.HEADERS_VERCEL_CACHE_TAGS] = options.tags.join(",");
            }
            if (options?.name) {
              optionalHeaders[import_index.HEADERS_VERCEL_CACHE_ITEM_NAME] = options.name;
            }
            const res = await fetch(`${this.endpoint}${key}`, {
              method: "POST",
              headers: {
                ...this.headers,
                ...optionalHeaders
              },
              body: JSON.stringify(value),
              signal: controller.signal
            });
            clearTimeout(timeoutId);
            if (res.status !== 200) {
              throw new Error(`Failed to set cache: ${res.status} ${res.statusText}`);
            }
          } catch (error) {
            clearTimeout(timeoutId);
            if (error.name === "AbortError") {
              const timeoutError = new Error(
                `Cache request timed out after ${this.timeout}ms`
              );
              timeoutError.stack = error.stack;
              this.onError?.(timeoutError);
            } else {
              this.onError?.(error);
            }
          }
        };
        this.delete = async (key) => {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), this.timeout);
          try {
            const res = await fetch(`${this.endpoint}${key}`, {
              method: "DELETE",
              headers: this.headers,
              signal: controller.signal
            });
            clearTimeout(timeoutId);
            if (res.status !== 200) {
              throw new Error(`Failed to delete cache: ${res.statusText}`);
            }
          } catch (error) {
            clearTimeout(timeoutId);
            if (error.name === "AbortError") {
              const timeoutError = new Error(
                `Cache request timed out after ${this.timeout}ms`
              );
              timeoutError.stack = error.stack;
              this.onError?.(timeoutError);
            } else {
              this.onError?.(error);
            }
          }
        };
        this.expireTag = async (tag) => {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), this.timeout);
          try {
            if (Array.isArray(tag)) {
              tag = tag.join(",");
            }
            const res = await fetch(`${this.endpoint}revalidate?tags=${tag}`, {
              method: "POST",
              headers: this.headers,
              signal: controller.signal
            });
            clearTimeout(timeoutId);
            if (res.status !== 200) {
              throw new Error(`Failed to revalidate tag: ${res.statusText}`);
            }
          } catch (error) {
            clearTimeout(timeoutId);
            if (error.name === "AbortError") {
              const timeoutError = new Error(
                `Cache request timed out after ${this.timeout}ms`
              );
              timeoutError.stack = error.stack;
              this.onError?.(timeoutError);
            } else {
              this.onError?.(error);
            }
          }
        };
        this.endpoint = endpoint;
        this.headers = headers;
        this.onError = onError;
        this.timeout = timeout;
      }
    };
  }
});

// node_modules/@vercel/functions/cache/index.js
var require_cache = __commonJS({
  "node_modules/@vercel/functions/cache/index.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var cache_exports = {};
    __export(cache_exports, {
      HEADERS_VERCEL_CACHE_ITEM_NAME: () => HEADERS_VERCEL_CACHE_ITEM_NAME,
      HEADERS_VERCEL_CACHE_STATE: () => HEADERS_VERCEL_CACHE_STATE,
      HEADERS_VERCEL_CACHE_TAGS: () => HEADERS_VERCEL_CACHE_TAGS,
      HEADERS_VERCEL_REVALIDATE: () => HEADERS_VERCEL_REVALIDATE,
      PkgCacheState: () => PkgCacheState,
      getCache: () => getCache2
    });
    module.exports = __toCommonJS(cache_exports);
    var import_get_context = require_get_context();
    var import_in_memory_cache = require_in_memory_cache();
    var import_build_client = require_build_client();
    var defaultKeyHashFunction = (key) => {
      let hash = 5381;
      for (let i = 0; i < key.length; i++) {
        hash = hash * 33 ^ key.charCodeAt(i);
      }
      return (hash >>> 0).toString(16);
    };
    var defaultNamespaceSeparator = "$";
    var inMemoryCacheInstance = null;
    var buildCacheInstance = null;
    var getCache2 = (cacheOptions) => {
      const resolveCache = () => {
        let cache;
        if ((0, import_get_context.getContext)().cache) {
          cache = (0, import_get_context.getContext)().cache;
        } else {
          cache = getCacheImplementation(
            process.env.SUSPENSE_CACHE_DEBUG === "true"
          );
        }
        return cache;
      };
      return wrapWithKeyTransformation(
        resolveCache,
        createKeyTransformer(cacheOptions)
      );
    };
    function createKeyTransformer(cacheOptions) {
      const hashFunction = cacheOptions?.keyHashFunction || defaultKeyHashFunction;
      return (key) => {
        if (!cacheOptions?.namespace)
          return hashFunction(key);
        const separator = cacheOptions.namespaceSeparator || defaultNamespaceSeparator;
        return `${cacheOptions.namespace}${separator}${hashFunction(key)}`;
      };
    }
    function wrapWithKeyTransformation(resolveCache, makeKey) {
      return {
        get: (key) => {
          return resolveCache().get(makeKey(key));
        },
        set: (key, value, options) => {
          return resolveCache().set(makeKey(key), value, {
            ...options,
            name: options?.name ?? key
          });
        },
        delete: (key) => {
          return resolveCache().delete(makeKey(key));
        },
        expireTag: (tag) => {
          return resolveCache().expireTag(tag);
        }
      };
    }
    var warnedCacheUnavailable = false;
    function getCacheImplementation(debug) {
      if (!inMemoryCacheInstance) {
        inMemoryCacheInstance = new import_in_memory_cache.InMemoryCache();
      }
      if (process.env.RUNTIME_CACHE_DISABLE_BUILD_CACHE === "true") {
        debug && console.log("Using InMemoryCache as build cache is disabled");
        return inMemoryCacheInstance;
      }
      const { RUNTIME_CACHE_ENDPOINT, RUNTIME_CACHE_HEADERS } = process.env;
      if (debug) {
        console.log("Runtime cache environment variables:", {
          RUNTIME_CACHE_ENDPOINT,
          RUNTIME_CACHE_HEADERS
        });
      }
      if (!RUNTIME_CACHE_ENDPOINT || !RUNTIME_CACHE_HEADERS) {
        if (!warnedCacheUnavailable) {
          console.warn(
            "Runtime Cache unavailable in this environment. Falling back to in-memory cache."
          );
          warnedCacheUnavailable = true;
        }
        return inMemoryCacheInstance;
      }
      if (!buildCacheInstance) {
        let parsedHeaders = {};
        try {
          parsedHeaders = JSON.parse(RUNTIME_CACHE_HEADERS);
        } catch (e) {
          console.error("Failed to parse RUNTIME_CACHE_HEADERS:", e);
          return inMemoryCacheInstance;
        }
        let timeout = 500;
        if (process.env.RUNTIME_CACHE_TIMEOUT) {
          const parsed = parseInt(process.env.RUNTIME_CACHE_TIMEOUT, 10);
          if (!isNaN(parsed) && parsed > 0) {
            timeout = parsed;
          } else {
            console.warn(
              `Invalid RUNTIME_CACHE_TIMEOUT value: "${process.env.RUNTIME_CACHE_TIMEOUT}". Using default: ${timeout}ms`
            );
          }
        }
        buildCacheInstance = new import_build_client.BuildCache({
          endpoint: RUNTIME_CACHE_ENDPOINT,
          headers: parsedHeaders,
          onError: (error) => console.error(error),
          timeout
        });
      }
      return buildCacheInstance;
    }
    var PkgCacheState = /* @__PURE__ */ ((PkgCacheState2) => {
      PkgCacheState2["Fresh"] = "fresh";
      PkgCacheState2["Stale"] = "stale";
      PkgCacheState2["Expired"] = "expired";
      PkgCacheState2["NotFound"] = "notFound";
      PkgCacheState2["Error"] = "error";
      return PkgCacheState2;
    })(PkgCacheState || {});
    var HEADERS_VERCEL_CACHE_STATE = "x-vercel-cache-state";
    var HEADERS_VERCEL_REVALIDATE = "x-vercel-revalidate";
    var HEADERS_VERCEL_CACHE_TAGS = "x-vercel-cache-tags";
    var HEADERS_VERCEL_CACHE_ITEM_NAME = "x-vercel-cache-item-name";
  }
});

// node_modules/@vercel/functions/db-connections/index.js
var require_db_connections = __commonJS({
  "node_modules/@vercel/functions/db-connections/index.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var db_connections_exports = {};
    __export(db_connections_exports, {
      attachDatabasePool: () => attachDatabasePool2,
      experimental_attachDatabasePool: () => experimental_attachDatabasePool2
    });
    module.exports = __toCommonJS(db_connections_exports);
    var import_get_context = require_get_context();
    var import_deadline = require_deadline();
    var DEBUG = !!process.env.DEBUG;
    function getIdleTimeout(dbPool) {
      if ("options" in dbPool && dbPool.options) {
        if ("idleTimeoutMillis" in dbPool.options) {
          return typeof dbPool.options.idleTimeoutMillis === "number" ? dbPool.options.idleTimeoutMillis : 1e4;
        }
        if ("maxIdleTimeMS" in dbPool.options) {
          return typeof dbPool.options.maxIdleTimeMS === "number" ? dbPool.options.maxIdleTimeMS : 0;
        }
        if ("status" in dbPool) {
          return 5e3;
        }
        if ("connect" in dbPool && "execute" in dbPool) {
          return 3e4;
        }
      }
      if ("config" in dbPool && dbPool.config) {
        if ("connectionConfig" in dbPool.config && dbPool.config.connectionConfig) {
          return dbPool.config.connectionConfig.idleTimeout || 6e4;
        }
        if ("idleTimeout" in dbPool.config) {
          return typeof dbPool.config.idleTimeout === "number" ? dbPool.config.idleTimeout : 6e4;
        }
      }
      if ("poolTimeout" in dbPool) {
        return typeof dbPool.poolTimeout === "number" ? dbPool.poolTimeout : 6e4;
      }
      if ("idleTimeout" in dbPool) {
        return typeof dbPool.idleTimeout === "number" ? dbPool.idleTimeout : 0;
      }
      return 1e4;
    }
    var fallbackDuration = 15 * 60 * 1e3;
    function captureRequest() {
      const context = (0, import_get_context.getContext)();
      return {
        waitUntil: context.waitUntil?.bind(context),
        deadline: (0, import_deadline.getDeadline)()?.getTime() ?? Date.now() + fallbackDuration
      };
    }
    var idleTimeouts = /* @__PURE__ */ new WeakMap();
    var attachedPgPools = /* @__PURE__ */ new WeakSet();
    function trackPgRequests(pgPool) {
      if (typeof pgPool.connect !== "function")
        return;
      const requests = /* @__PURE__ */ new WeakMap();
      const connect = pgPool.connect.bind(pgPool);
      function connectWithContext(callback) {
        const request = captureRequest();
        if (callback) {
          return connect(function(...args) {
            const [error, client] = args;
            if (!error && client)
              requests.set(client, request);
            callback.apply(this, args);
          });
        }
        return connect().then((client) => {
          requests.set(client, request);
          return client;
        });
      }
      pgPool.connect = connectWithContext;
      return requests;
    }
    function waitUntilIdleTimeout(dbPool, request = captureRequest()) {
      if (!process.env.VERCEL_URL || // This is not set during builds where we don't need to wait for idle connections using the mechanism
      !process.env.VERCEL_REGION) {
        return;
      }
      if (!request?.waitUntil) {
        console.warn("Pool release event triggered outside of request scope.");
        return;
      }
      let { waitUntil: waitUntil2, deadline } = request;
      const previous = idleTimeouts.get(dbPool);
      if (previous) {
        if (previous.deadline > deadline) {
          waitUntil2 = previous.waitUntil;
          deadline = previous.deadline;
        }
        clearTimeout(previous.timeout);
        previous.resolve();
      }
      const waitTime = Math.min(
        getIdleTimeout(dbPool) + 100,
        Math.max(100, deadline - Date.now() - 1e3)
      );
      const promise = new Promise((resolve) => {
        const timeout = setTimeout(() => {
          if (idleTimeouts.get(dbPool)?.timeout === timeout) {
            idleTimeouts.delete(dbPool);
          }
          resolve();
          if (DEBUG) {
            console.log(
              "Database pool idle timeout reached. Releasing connections."
            );
          }
        }, waitTime);
        idleTimeouts.set(dbPool, { timeout, resolve, waitUntil: waitUntil2, deadline });
      });
      waitUntil2(promise);
    }
    function attachDatabasePool2(dbPool) {
      if ("on" in dbPool && dbPool.on && "options" in dbPool && "idleTimeoutMillis" in dbPool.options) {
        const pgPool = dbPool;
        if (attachedPgPools.has(pgPool))
          return;
        const requests = trackPgRequests(pgPool);
        pgPool.on("release", (_error, client) => {
          if (DEBUG) {
            console.log("Client released from pool");
          }
          const request = requests ? (client && requests.get(client)) ?? null : captureRequest();
          if (client)
            requests?.delete(client);
          waitUntilIdleTimeout(dbPool, request);
        });
        attachedPgPools.add(pgPool);
        return;
      } else if ("on" in dbPool && dbPool.on && "config" in dbPool && dbPool.config && "connectionConfig" in dbPool.config) {
        const mysqlPool = dbPool;
        mysqlPool.on("release", () => {
          if (DEBUG) {
            console.log("MySQL client released from pool");
          }
          waitUntilIdleTimeout(dbPool);
        });
        return;
      } else if ("on" in dbPool && dbPool.on && "config" in dbPool && dbPool.config && "idleTimeout" in dbPool.config) {
        const mysql2Pool = dbPool;
        mysql2Pool.on("release", () => {
          if (DEBUG) {
            console.log("MySQL2/MariaDB client released from pool");
          }
          waitUntilIdleTimeout(dbPool);
        });
        return;
      }
      if ("on" in dbPool && dbPool.on && "options" in dbPool && dbPool.options && "maxIdleTimeMS" in dbPool.options) {
        const mongoPool = dbPool;
        mongoPool.on("connectionCheckedOut", () => {
          if (DEBUG) {
            console.log("MongoDB connection checked out");
          }
          waitUntilIdleTimeout(dbPool);
        });
        return;
      }
      if ("on" in dbPool && dbPool.on && "options" in dbPool && dbPool.options && "socket" in dbPool.options) {
        const redisPool = dbPool;
        redisPool.on("end", () => {
          if (DEBUG) {
            console.log("Redis connection ended");
          }
          waitUntilIdleTimeout(dbPool);
        });
        return;
      }
      throw new Error("Unsupported database pool type");
    }
    var experimental_attachDatabasePool2 = attachDatabasePool2;
  }
});

// node_modules/@vercel/functions/purge/index.js
var require_purge = __commonJS({
  "node_modules/@vercel/functions/purge/index.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var purge_exports = {};
    __export(purge_exports, {
      dangerouslyDeleteBySrcImage: () => dangerouslyDeleteBySrcImage2,
      dangerouslyDeleteByTag: () => dangerouslyDeleteByTag2,
      invalidateBySrcImage: () => invalidateBySrcImage2,
      invalidateByTag: () => invalidateByTag2
    });
    module.exports = __toCommonJS(purge_exports);
    var import_get_context = require_get_context();
    var invalidateByTag2 = (tag) => {
      const api = (0, import_get_context.getContext)().purge;
      if (api) {
        return api.invalidateByTag(tag);
      }
      return Promise.resolve();
    };
    var dangerouslyDeleteByTag2 = (tag, options) => {
      const api = (0, import_get_context.getContext)().purge;
      if (api) {
        return api.dangerouslyDeleteByTag(tag, options);
      }
      return Promise.resolve();
    };
    var invalidateBySrcImage2 = (src) => {
      const api = (0, import_get_context.getContext)().purge;
      return api ? api.invalidateBySrcImage(src) : Promise.resolve();
    };
    var dangerouslyDeleteBySrcImage2 = (src, options) => {
      const api = (0, import_get_context.getContext)().purge;
      return api ? api.dangerouslyDeleteBySrcImage(src, options) : Promise.resolve();
    };
  }
});

// node_modules/@vercel/functions/addcachetag/index.js
var require_addcachetag = __commonJS({
  "node_modules/@vercel/functions/addcachetag/index.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var addcachetag_exports = {};
    __export(addcachetag_exports, {
      addCacheTag: () => addCacheTag2
    });
    module.exports = __toCommonJS(addcachetag_exports);
    var import_get_context = require_get_context();
    var addCacheTag2 = (tag) => {
      const addCacheTag22 = (0, import_get_context.getContext)().addCacheTag;
      if (addCacheTag22) {
        return addCacheTag22(tag);
      }
      return Promise.resolve();
    };
  }
});

// node_modules/@vercel/functions/websocket/index.js
var require_websocket = __commonJS({
  "node_modules/@vercel/functions/websocket/index.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var websocket_exports = {};
    __export(websocket_exports, {
      experimental_upgradeWebSocket: () => experimental_upgradeWebSocket2,
      upgradeWebSocket: () => upgradeWebSocket2
    });
    module.exports = __toCommonJS(websocket_exports);
    var import_get_context = require_get_context();
    var DEFAULT_MAX_PAYLOAD = 256 * 1024;
    async function loadWebSocketServer() {
      try {
        const ws = await import("ws");
        return ws.WebSocketServer;
      } catch {
        throw new Error(
          'The "ws" package is required for upgradeWebSocket(). Install it with: npm install ws'
        );
      }
    }
    async function upgradeWebSocket2(handler, options = {}) {
      const ctx = (0, import_get_context.getContext)();
      if (typeof ctx.upgradeWebSocket !== "function") {
        throw new Error(
          "upgradeWebSocket is not available in the current runtime environment. This feature requires a Vercel runtime that supports WebSocket upgrades."
        );
      }
      const WebSocketServer = await loadWebSocketServer();
      const { req, socket, head } = ctx.upgradeWebSocket();
      const wss = new WebSocketServer({
        noServer: true,
        maxPayload: options.maxPayload ?? DEFAULT_MAX_PAYLOAD
      });
      const ws = await new Promise((resolve, reject) => {
        const cleanup = () => {
          socket.removeListener("error", onError);
          socket.removeListener("close", onClose);
        };
        const rejectUpgrade = (err) => {
          cleanup();
          if (err instanceof Error) {
            reject(err);
            return;
          }
          const error = new Error("WebSocket upgrade failed");
          error.cause = err;
          reject(error);
        };
        const resolveUpgrade = (ws2) => {
          cleanup();
          resolve(ws2);
        };
        const onError = (err) => rejectUpgrade(err);
        const onClose = () => rejectUpgrade(
          new Error("socket closed before the WebSocket upgrade completed")
        );
        socket.once("error", onError);
        socket.once("close", onClose);
        try {
          wss.handleUpgrade(req, socket, head, resolveUpgrade);
        } catch (err) {
          rejectUpgrade(err);
        }
      });
      try {
        await handler(ws);
      } catch (err) {
        ws.close(1011, "WebSocket handler failed");
        throw err;
      }
      return new Response(null, { status: 204 });
    }
    var experimental_upgradeWebSocket2 = upgradeWebSocket2;
  }
});

// node_modules/@vercel/oidc/dist/version.js
var require_version = __commonJS({
  "node_modules/@vercel/oidc/dist/version.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var version_exports = {};
    __export(version_exports, {
      version: () => version
    });
    module.exports = __toCommonJS(version_exports);
    var version = "5.0.1";
  }
});

// node_modules/@vercel/oidc/dist/exchange-vercel-oidc-token.js
var require_exchange_vercel_oidc_token = __commonJS({
  "node_modules/@vercel/oidc/dist/exchange-vercel-oidc-token.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var exchange_vercel_oidc_token_exports = {};
    __export(exchange_vercel_oidc_token_exports, {
      exchangeVercelOidcToken: () => exchangeVercelOidcToken2
    });
    module.exports = __toCommonJS(exchange_vercel_oidc_token_exports);
    var import_version = require_version();
    var TokenCache = class {
      constructor(maxEntries) {
        this.maxEntries = maxEntries;
        this.entries = /* @__PURE__ */ new Map();
      }
      /**
       * Returns a cached token for the key when present and unexpired, refreshing
       * its recency for LRU eviction. Expired entries are removed on access.
       */
      get(key) {
        const entry = this.entries.get(key);
        if (entry === void 0) {
          return void 0;
        }
        if (entry.expiresAt <= Date.now()) {
          this.entries.delete(key);
          return void 0;
        }
        this.entries.delete(key);
        this.entries.set(key, entry);
        return entry.token;
      }
      /**
       * Stores a token under the key and evicts the least-recently-used entries
       * once the cache exceeds its size limit.
       */
      set({
        key,
        token,
        expiresAt
      }) {
        this.entries.delete(key);
        this.entries.set(key, { token, expiresAt });
        while (this.entries.size > this.maxEntries) {
          const oldest = this.entries.keys().next().value;
          if (oldest === void 0) {
            break;
          }
          this.entries.delete(oldest);
        }
      }
    };
    var MAX_CACHE_ENTRIES = 1e3;
    var tokenCache = new TokenCache(MAX_CACHE_ENTRIES);
    async function getCacheKey(options) {
      const input = JSON.stringify([options.token, options.audience, options.jti]);
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(input)
      );
      return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
    }
    async function exchangeVercelOidcToken2(options) {
      const cacheKey = await getCacheKey(options);
      if (!options.skipCache) {
        const cached = tokenCache.get(cacheKey);
        if (cached !== void 0) {
          return cached;
        }
      }
      const response = await fetch("https://oidc.vercel.com/~token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": `@vercel/oidc@${import_version.version}`
        },
        body: JSON.stringify({
          token: options.token,
          aud: options.audience,
          ...options.jti ? { jti: options.jti } : void 0
        })
      });
      if (!response.ok) {
        throw new Error(
          `Failed to exchange token: ${await readErrorMessage(response)}`
        );
      }
      let data;
      try {
        data = await response.json();
      } catch (_error) {
        throw new Error("Failed to exchange token: response was not valid JSON");
      }
      if (!data || typeof data !== "object" || !("token" in data) || typeof data.token !== "string") {
        throw new Error(
          "Failed to exchange token: response did not contain a token"
        );
      }
      const { token } = data;
      const expiry = "expiry" in data && typeof data.expiry === "number" ? data.expiry : void 0;
      if (expiry !== void 0) {
        const expiresAt = expiry * 1e3;
        if (expiresAt > Date.now()) {
          tokenCache.set({ key: cacheKey, token, expiresAt });
        }
      }
      return token;
    }
    async function readErrorMessage(response) {
      try {
        const data = await response.json();
        if (data && typeof data === "object" && "error" in data && typeof data.error === "string") {
          return data.error;
        }
      } catch (_error) {
      }
      return response.statusText || `HTTP ${response.status}`;
    }
  }
});

// node_modules/@vercel/oidc/dist/get-context.js
var require_get_context2 = __commonJS({
  "node_modules/@vercel/oidc/dist/get-context.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var get_context_exports = {};
    __export(get_context_exports, {
      SYMBOL_FOR_REQ_CONTEXT: () => SYMBOL_FOR_REQ_CONTEXT,
      getContext: () => getContext2
    });
    module.exports = __toCommonJS(get_context_exports);
    var SYMBOL_FOR_REQ_CONTEXT = Symbol.for("@vercel/request-context");
    function getContext2() {
      const fromSymbol = globalThis;
      return fromSymbol[SYMBOL_FOR_REQ_CONTEXT]?.get?.() ?? {};
    }
  }
});

// node_modules/@vercel/oidc/dist/get-vercel-oidc-token-sync.js
var require_get_vercel_oidc_token_sync = __commonJS({
  "node_modules/@vercel/oidc/dist/get-vercel-oidc-token-sync.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var get_vercel_oidc_token_sync_exports = {};
    __export(get_vercel_oidc_token_sync_exports, {
      getVercelOidcTokenSync: () => getVercelOidcTokenSync2
    });
    module.exports = __toCommonJS(get_vercel_oidc_token_sync_exports);
    var import_get_context = require_get_context2();
    function getVercelOidcTokenSync2() {
      const token = (0, import_get_context.getContext)().headers?.["x-vercel-oidc-token"] ?? process.env.VERCEL_OIDC_TOKEN;
      if (!token) {
        throw new Error(
          `The 'x-vercel-oidc-token' header is missing from the request.`
        );
      }
      return token;
    }
  }
});

// node_modules/@vercel/oidc/dist/token-error.js
var require_token_error = __commonJS({
  "node_modules/@vercel/oidc/dist/token-error.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var token_error_exports = {};
    __export(token_error_exports, {
      VercelOidcTokenError: () => VercelOidcTokenError
    });
    module.exports = __toCommonJS(token_error_exports);
    var VercelOidcTokenError = class extends Error {
      constructor(message, cause) {
        super(message);
        this.name = "VercelOidcTokenError";
        this.cause = cause;
      }
      toString() {
        if (this.cause) {
          return `${this.name}: ${this.message}: ${this.cause}`;
        }
        return `${this.name}: ${this.message}`;
      }
    };
  }
});

// node_modules/@vercel/cli-exec/dist/errors.js
var require_errors = __commonJS({
  "node_modules/@vercel/cli-exec/dist/errors.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var errors_exports = {};
    __export(errors_exports, {
      VercelCliError: () => VercelCliError2,
      assertValidCwd: () => assertValidCwd,
      getCliNotFoundMessage: () => getCliNotFoundMessage,
      toVercelCliError: () => toVercelCliError
    });
    module.exports = __toCommonJS(errors_exports);
    var import_promises = __require("node:fs/promises");
    var VercelCliError2 = class extends Error {
      constructor(options) {
        super(options.message);
        this.name = "VercelCliError";
        this.code = options.code;
        this.invocation = options.invocation;
        this.stdout = options.stdout;
        this.stderr = options.stderr;
        this.exitCode = options.exitCode;
        if (options.cause !== void 0) {
          this.cause = options.cause;
        }
      }
    };
    function getCliNotFoundMessage(diagnostics) {
      const details = [];
      const { localBinSearch } = diagnostics;
      if (localBinSearch.stopReason === "project-root-marker") {
        details.push(
          `Local bin lookup stopped at ${JSON.stringify(localBinSearch.stoppedAt)} (${JSON.stringify(localBinSearch.markerPath)}).`
        );
      } else if (localBinSearch.stopReason === "filesystem-root") {
        details.push(
          `No project root marker was found from ${JSON.stringify(localBinSearch.searchRoot)}; local bin lookup reached the filesystem root.`
        );
      }
      for (const skippedNodeModules of localBinSearch.skippedNodeModules) {
        details.push(
          `Skipped ${JSON.stringify(skippedNodeModules.directory)}: ${skippedNodeModules.reason}.`
        );
      }
      for (const skippedLocalBin of diagnostics.skippedLocalBins) {
        details.push(
          `Skipped ${JSON.stringify(skippedLocalBin.candidate)}: ${skippedLocalBin.reason}.`
        );
      }
      if (details.length === 0) {
        return "Unable to find a usable Vercel CLI installation.";
      }
      return ["Unable to find a usable Vercel CLI installation.", ...details].join(
        "\n"
      );
    }
    async function assertValidCwd(cwd) {
      try {
        if (!(await (0, import_promises.stat)(cwd)).isDirectory()) {
          throw new Error("not a directory");
        }
      } catch {
        throw new VercelCliError2({
          code: "VERCEL_CLI_INVALID_CWD",
          message: `Working directory ${JSON.stringify(cwd)} does not exist or is not a directory.`
        });
      }
    }
    function toVercelCliError(invocation, error) {
      if (typeof error === "object" && error !== null) {
        const execaError = error;
        if (execaError.code === "ENOENT") {
          return new VercelCliError2({
            code: "VERCEL_CLI_NOT_FOUND",
            message: `Unable to find Vercel CLI command ${JSON.stringify(invocation.command)}.`,
            invocation,
            cause: error
          });
        }
        if (execaError.code === "EACCES" || execaError.code === "EPERM") {
          return new VercelCliError2({
            code: "VERCEL_CLI_PERMISSION_DENIED",
            message: `Permission denied while executing Vercel CLI command ${JSON.stringify(invocation.command)}.`,
            invocation,
            cause: error
          });
        }
        if (execaError.timedOut) {
          return new VercelCliError2({
            code: "VERCEL_CLI_TIMED_OUT",
            message: `Timed out while executing Vercel CLI command ${JSON.stringify(invocation.command)}.`,
            invocation,
            stdout: execaError.stdout,
            stderr: execaError.stderr,
            cause: error
          });
        }
        if (execaError.isCanceled) {
          return new VercelCliError2({
            code: "VERCEL_CLI_CANCELED",
            message: `Canceled while executing Vercel CLI command ${JSON.stringify(invocation.command)}.`,
            invocation,
            stdout: execaError.stdout,
            stderr: execaError.stderr,
            cause: error
          });
        }
        if (execaError.signal) {
          return new VercelCliError2({
            code: "VERCEL_CLI_SIGNALED",
            message: `Vercel CLI command ${JSON.stringify(invocation.command)} exited due to signal ${execaError.signal}.`,
            invocation,
            stdout: execaError.stdout,
            stderr: execaError.stderr,
            cause: error
          });
        }
        if (typeof execaError.exitCode === "number") {
          return new VercelCliError2({
            code: "VERCEL_CLI_ERRORED",
            message: execaError.shortMessage ?? execaError.message ?? `Vercel CLI command ${JSON.stringify(invocation.command)} exited with code ${execaError.exitCode}.`,
            invocation,
            stdout: execaError.stdout,
            stderr: execaError.stderr,
            exitCode: execaError.exitCode,
            cause: error
          });
        }
      }
      return new VercelCliError2({
        code: "VERCEL_CLI_EXEC_FAILED",
        message: `Could not execute Vercel CLI command ${JSON.stringify(invocation.command)}.`,
        invocation,
        cause: error
      });
    }
  }
});

// node_modules/isexe/windows.js
var require_windows = __commonJS({
  "node_modules/isexe/windows.js"(exports, module) {
    module.exports = isexe;
    isexe.sync = sync;
    var fs = __require("fs");
    function checkPathExt(path, options) {
      var pathext = options.pathExt !== void 0 ? options.pathExt : process.env.PATHEXT;
      if (!pathext) {
        return true;
      }
      pathext = pathext.split(";");
      if (pathext.indexOf("") !== -1) {
        return true;
      }
      for (var i = 0; i < pathext.length; i++) {
        var p = pathext[i].toLowerCase();
        if (p && path.substr(-p.length).toLowerCase() === p) {
          return true;
        }
      }
      return false;
    }
    function checkStat(stat, path, options) {
      if (!stat.isSymbolicLink() && !stat.isFile()) {
        return false;
      }
      return checkPathExt(path, options);
    }
    function isexe(path, options, cb) {
      fs.stat(path, function(er, stat) {
        cb(er, er ? false : checkStat(stat, path, options));
      });
    }
    function sync(path, options) {
      return checkStat(fs.statSync(path), path, options);
    }
  }
});

// node_modules/isexe/mode.js
var require_mode = __commonJS({
  "node_modules/isexe/mode.js"(exports, module) {
    module.exports = isexe;
    isexe.sync = sync;
    var fs = __require("fs");
    function isexe(path, options, cb) {
      fs.stat(path, function(er, stat) {
        cb(er, er ? false : checkStat(stat, options));
      });
    }
    function sync(path, options) {
      return checkStat(fs.statSync(path), options);
    }
    function checkStat(stat, options) {
      return stat.isFile() && checkMode(stat, options);
    }
    function checkMode(stat, options) {
      var mod = stat.mode;
      var uid = stat.uid;
      var gid = stat.gid;
      var myUid = options.uid !== void 0 ? options.uid : process.getuid && process.getuid();
      var myGid = options.gid !== void 0 ? options.gid : process.getgid && process.getgid();
      var u = parseInt("100", 8);
      var g = parseInt("010", 8);
      var o = parseInt("001", 8);
      var ug = u | g;
      var ret = mod & o || mod & g && gid === myGid || mod & u && uid === myUid || mod & ug && myUid === 0;
      return ret;
    }
  }
});

// node_modules/isexe/index.js
var require_isexe = __commonJS({
  "node_modules/isexe/index.js"(exports, module) {
    var fs = __require("fs");
    var core;
    if (process.platform === "win32" || global.TESTING_WINDOWS) {
      core = require_windows();
    } else {
      core = require_mode();
    }
    module.exports = isexe;
    isexe.sync = sync;
    function isexe(path, options, cb) {
      if (typeof options === "function") {
        cb = options;
        options = {};
      }
      if (!cb) {
        if (typeof Promise !== "function") {
          throw new TypeError("callback not provided");
        }
        return new Promise(function(resolve, reject) {
          isexe(path, options || {}, function(er, is) {
            if (er) {
              reject(er);
            } else {
              resolve(is);
            }
          });
        });
      }
      core(path, options || {}, function(er, is) {
        if (er) {
          if (er.code === "EACCES" || options && options.ignoreErrors) {
            er = null;
            is = false;
          }
        }
        cb(er, is);
      });
    }
    function sync(path, options) {
      try {
        return core.sync(path, options || {});
      } catch (er) {
        if (options && options.ignoreErrors || er.code === "EACCES") {
          return false;
        } else {
          throw er;
        }
      }
    }
  }
});

// node_modules/which/which.js
var require_which = __commonJS({
  "node_modules/which/which.js"(exports, module) {
    var isWindows = process.platform === "win32" || process.env.OSTYPE === "cygwin" || process.env.OSTYPE === "msys";
    var path = __require("path");
    var COLON = isWindows ? ";" : ":";
    var isexe = require_isexe();
    var getNotFoundError = (cmd) => Object.assign(new Error(`not found: ${cmd}`), { code: "ENOENT" });
    var getPathInfo = (cmd, opt) => {
      const colon = opt.colon || COLON;
      const pathEnv = cmd.match(/\//) || isWindows && cmd.match(/\\/) ? [""] : [
        // windows always checks the cwd first
        ...isWindows ? [process.cwd()] : [],
        ...(opt.path || process.env.PATH || /* istanbul ignore next: very unusual */
        "").split(colon)
      ];
      const pathExtExe = isWindows ? opt.pathExt || process.env.PATHEXT || ".EXE;.CMD;.BAT;.COM" : "";
      const pathExt = isWindows ? pathExtExe.split(colon) : [""];
      if (isWindows) {
        if (cmd.indexOf(".") !== -1 && pathExt[0] !== "")
          pathExt.unshift("");
      }
      return {
        pathEnv,
        pathExt,
        pathExtExe
      };
    };
    var which = (cmd, opt, cb) => {
      if (typeof opt === "function") {
        cb = opt;
        opt = {};
      }
      if (!opt)
        opt = {};
      const { pathEnv, pathExt, pathExtExe } = getPathInfo(cmd, opt);
      const found = [];
      const step = (i) => new Promise((resolve, reject) => {
        if (i === pathEnv.length)
          return opt.all && found.length ? resolve(found) : reject(getNotFoundError(cmd));
        const ppRaw = pathEnv[i];
        const pathPart = /^".*"$/.test(ppRaw) ? ppRaw.slice(1, -1) : ppRaw;
        const pCmd = path.join(pathPart, cmd);
        const p = !pathPart && /^\.[\\\/]/.test(cmd) ? cmd.slice(0, 2) + pCmd : pCmd;
        resolve(subStep(p, i, 0));
      });
      const subStep = (p, i, ii) => new Promise((resolve, reject) => {
        if (ii === pathExt.length)
          return resolve(step(i + 1));
        const ext = pathExt[ii];
        isexe(p + ext, { pathExt: pathExtExe }, (er, is) => {
          if (!er && is) {
            if (opt.all)
              found.push(p + ext);
            else
              return resolve(p + ext);
          }
          return resolve(subStep(p, i, ii + 1));
        });
      });
      return cb ? step(0).then((res) => cb(null, res), cb) : step(0);
    };
    var whichSync = (cmd, opt) => {
      opt = opt || {};
      const { pathEnv, pathExt, pathExtExe } = getPathInfo(cmd, opt);
      const found = [];
      for (let i = 0; i < pathEnv.length; i++) {
        const ppRaw = pathEnv[i];
        const pathPart = /^".*"$/.test(ppRaw) ? ppRaw.slice(1, -1) : ppRaw;
        const pCmd = path.join(pathPart, cmd);
        const p = !pathPart && /^\.[\\\/]/.test(cmd) ? cmd.slice(0, 2) + pCmd : pCmd;
        for (let j = 0; j < pathExt.length; j++) {
          const cur = p + pathExt[j];
          try {
            const is = isexe.sync(cur, { pathExt: pathExtExe });
            if (is) {
              if (opt.all)
                found.push(cur);
              else
                return cur;
            }
          } catch (ex) {
          }
        }
      }
      if (opt.all && found.length)
        return found;
      if (opt.nothrow)
        return null;
      throw getNotFoundError(cmd);
    };
    module.exports = which;
    which.sync = whichSync;
  }
});

// node_modules/path-key/index.js
var require_path_key = __commonJS({
  "node_modules/path-key/index.js"(exports, module) {
    "use strict";
    var pathKey = (options = {}) => {
      const environment = options.env || process.env;
      const platform = options.platform || process.platform;
      if (platform !== "win32") {
        return "PATH";
      }
      return Object.keys(environment).reverse().find((key) => key.toUpperCase() === "PATH") || "Path";
    };
    module.exports = pathKey;
    module.exports.default = pathKey;
  }
});

// node_modules/cross-spawn/lib/util/resolveCommand.js
var require_resolveCommand = __commonJS({
  "node_modules/cross-spawn/lib/util/resolveCommand.js"(exports, module) {
    "use strict";
    var path = __require("path");
    var which = require_which();
    var getPathKey = require_path_key();
    function getPathExt(env) {
      const key = Object.keys(env).find((name) => name.toUpperCase() === "PATHEXT");
      return key ? env[key] : void 0;
    }
    function resolveCommandAttempt(parsed, withoutPathExt) {
      const env = parsed.options.env || process.env;
      const cwd = process.cwd();
      const hasCustomCwd = parsed.options.cwd != null;
      const shouldSwitchCwd = hasCustomCwd && process.chdir !== void 0 && !process.chdir.disabled;
      if (shouldSwitchCwd) {
        try {
          process.chdir(parsed.options.cwd);
        } catch (err) {
        }
      }
      let resolved;
      try {
        resolved = which.sync(parsed.command, {
          path: env[getPathKey({ env })],
          pathExt: withoutPathExt ? path.delimiter : getPathExt(env)
        });
      } catch (e) {
      } finally {
        if (shouldSwitchCwd) {
          process.chdir(cwd);
        }
      }
      if (resolved) {
        resolved = path.resolve(hasCustomCwd ? parsed.options.cwd : "", resolved);
      }
      return resolved;
    }
    function resolveCommand(parsed) {
      return resolveCommandAttempt(parsed) || resolveCommandAttempt(parsed, true);
    }
    module.exports = resolveCommand;
  }
});

// node_modules/cross-spawn/lib/util/escape.js
var require_escape = __commonJS({
  "node_modules/cross-spawn/lib/util/escape.js"(exports, module) {
    "use strict";
    var metaCharsRegExp = /([()\][!^"`<>&|;, *?])/g;
    var lineBreakRegExp = /[\r\n]/;
    function assertNoLineBreaks(arg) {
      if (lineBreakRegExp.test(arg)) {
        throw new TypeError("The command and its arguments cannot contain line breaks when executed through cmd.exe");
      }
    }
    function escapePercent(arg) {
      return arg.replace(/%/g, "%%cd:~,%");
    }
    function quoteArgument(arg, escapedQuote) {
      let quoted = '"';
      let backslashes = 0;
      for (const char of arg) {
        if (char === "\\") {
          backslashes += 1;
          continue;
        }
        if (char === '"') {
          quoted += "\\".repeat(backslashes * 2) + escapedQuote;
        } else {
          quoted += "\\".repeat(backslashes) + char;
        }
        backslashes = 0;
      }
      return `${quoted}${"\\".repeat(backslashes * 2)}"`;
    }
    function escapeCommand(arg) {
      assertNoLineBreaks(arg);
      return `"${escapePercent(arg)}"`;
    }
    function escapeArgument(arg) {
      arg = `${arg}`;
      assertNoLineBreaks(arg);
      arg = quoteArgument(arg, '\\"');
      arg = escapePercent(arg.replace(metaCharsRegExp, "^$1"));
      return arg;
    }
    function escapeBatchCommand(arg) {
      assertNoLineBreaks(arg);
      return `"${escapePercent(arg)}"`;
    }
    function escapeBatchArgument(arg) {
      arg = `${arg}`;
      assertNoLineBreaks(arg);
      return escapePercent(quoteArgument(arg, '""'));
    }
    module.exports.command = escapeCommand;
    module.exports.argument = escapeArgument;
    module.exports.batchCommand = escapeBatchCommand;
    module.exports.batchArgument = escapeBatchArgument;
  }
});

// node_modules/shebang-regex/index.js
var require_shebang_regex = __commonJS({
  "node_modules/shebang-regex/index.js"(exports, module) {
    "use strict";
    module.exports = /^#!(.*)/;
  }
});

// node_modules/shebang-command/index.js
var require_shebang_command = __commonJS({
  "node_modules/shebang-command/index.js"(exports, module) {
    "use strict";
    var shebangRegex = require_shebang_regex();
    module.exports = (string = "") => {
      const match = string.match(shebangRegex);
      if (!match) {
        return null;
      }
      const [path, argument] = match[0].replace(/#! ?/, "").split(" ");
      const binary = path.split("/").pop();
      if (binary === "env") {
        return argument;
      }
      return argument ? `${binary} ${argument}` : binary;
    };
  }
});

// node_modules/cross-spawn/lib/util/readShebang.js
var require_readShebang = __commonJS({
  "node_modules/cross-spawn/lib/util/readShebang.js"(exports, module) {
    "use strict";
    var fs = __require("fs");
    var shebangCommand = require_shebang_command();
    function readShebang(command) {
      const size = 150;
      const buffer = Buffer.alloc(size);
      let fd;
      try {
        fd = fs.openSync(command, "r");
        fs.readSync(fd, buffer, 0, size, 0);
      } catch (e) {
      } finally {
        if (fd !== void 0) {
          try {
            fs.closeSync(fd);
          } catch (e) {
          }
        }
      }
      return shebangCommand(buffer.toString());
    }
    module.exports = readShebang;
  }
});

// node_modules/cross-spawn/lib/parse.js
var require_parse = __commonJS({
  "node_modules/cross-spawn/lib/parse.js"(exports, module) {
    "use strict";
    var path = __require("path");
    var resolveCommand = require_resolveCommand();
    var escape = require_escape();
    var readShebang = require_readShebang();
    var isWin = process.platform === "win32";
    var isExecutableRegExp = /\.(?:com|exe)$/i;
    var isBatchFileRegExp = /\.(?:bat|cmd)$/i;
    var trailingDotsAndSpacesRegExp = /[.\s]+$/;
    function detectShebang(parsed) {
      parsed.file = resolveCommand(parsed);
      const shebang = parsed.file && readShebang(parsed.file);
      if (shebang) {
        parsed.args.unshift(parsed.file);
        parsed.command = shebang;
        return resolveCommand(parsed);
      }
      return parsed.file;
    }
    function isBatchFile(parsed, commandFile) {
      if (commandFile) {
        return isBatchFileRegExp.test(commandFile.replace(trailingDotsAndSpacesRegExp, ""));
      }
      const command = parsed.command.replace(trailingDotsAndSpacesRegExp, "");
      const file = command !== parsed.command ? resolveCommand(Object.assign({}, parsed, { command })) : null;
      return isBatchFileRegExp.test(file || command);
    }
    function parseNonShell(parsed) {
      if (!isWin) {
        return parsed;
      }
      parsed.command = parsed.command.replace(/"/g, "");
      const commandFile = detectShebang(parsed);
      const needsShell = !isExecutableRegExp.test(commandFile);
      if (parsed.options.forceShell || needsShell) {
        parsed.command = path.normalize(parsed.command);
        if (isBatchFile(parsed, commandFile)) {
          parsed.command = escape.batchCommand(commandFile ? path.normalize(commandFile) : parsed.command);
          parsed.args = parsed.args.map((arg) => escape.batchArgument(arg));
        } else {
          parsed.command = escape.command(parsed.command);
          parsed.args = parsed.args.map((arg) => escape.argument(arg));
        }
        const shellCommand = [parsed.command].concat(parsed.args).join(" ");
        parsed.args = ["/d", "/e:on", "/v:off", "/s", "/c", `"${shellCommand}"`];
        parsed.command = process.env.comspec || "cmd.exe";
        parsed.options.windowsVerbatimArguments = true;
      }
      return parsed;
    }
    function parse(command, args, options) {
      if (args && !Array.isArray(args)) {
        options = args;
        args = null;
      }
      args = args ? args.slice(0) : [];
      options = Object.assign({}, options);
      const parsed = {
        command,
        args,
        options,
        file: void 0,
        original: {
          command,
          args
        }
      };
      return options.shell ? parsed : parseNonShell(parsed);
    }
    module.exports = parse;
  }
});

// node_modules/cross-spawn/lib/enoent.js
var require_enoent = __commonJS({
  "node_modules/cross-spawn/lib/enoent.js"(exports, module) {
    "use strict";
    var isWin = process.platform === "win32";
    function notFoundError(original, syscall) {
      return Object.assign(new Error(`${syscall} ${original.command} ENOENT`), {
        code: "ENOENT",
        errno: "ENOENT",
        syscall: `${syscall} ${original.command}`,
        path: original.command,
        spawnargs: original.args
      });
    }
    function hookChildProcess(cp, parsed) {
      if (!isWin) {
        return;
      }
      const originalEmit = cp.emit;
      cp.emit = function(name, arg1) {
        if (name === "exit") {
          const err = verifyENOENT(arg1, parsed);
          if (err) {
            return originalEmit.call(cp, "error", err);
          }
        }
        return originalEmit.apply(cp, arguments);
      };
    }
    function verifyENOENT(status, parsed) {
      if (isWin && status === 1 && !parsed.file) {
        return notFoundError(parsed.original, "spawn");
      }
      return null;
    }
    function verifyENOENTSync(status, parsed) {
      if (isWin && status === 1 && !parsed.file) {
        return notFoundError(parsed.original, "spawnSync");
      }
      return null;
    }
    module.exports = {
      hookChildProcess,
      verifyENOENT,
      verifyENOENTSync,
      notFoundError
    };
  }
});

// node_modules/cross-spawn/index.js
var require_cross_spawn = __commonJS({
  "node_modules/cross-spawn/index.js"(exports, module) {
    "use strict";
    var cp = __require("child_process");
    var parse = require_parse();
    var enoent = require_enoent();
    function spawn(command, args, options) {
      const parsed = parse(command, args, options);
      const spawned = cp.spawn(parsed.command, parsed.args, parsed.options);
      enoent.hookChildProcess(spawned, parsed);
      return spawned;
    }
    function spawnSync(command, args, options) {
      const parsed = parse(command, args, options);
      const result = cp.spawnSync(parsed.command, parsed.args, parsed.options);
      result.error = result.error || enoent.verifyENOENTSync(result.status, parsed);
      return result;
    }
    module.exports = spawn;
    module.exports.spawn = spawn;
    module.exports.sync = spawnSync;
    module.exports._parse = parse;
    module.exports._enoent = enoent;
  }
});

// node_modules/strip-final-newline/index.js
var require_strip_final_newline = __commonJS({
  "node_modules/strip-final-newline/index.js"(exports, module) {
    "use strict";
    module.exports = (input) => {
      const LF = typeof input === "string" ? "\n" : "\n".charCodeAt();
      const CR = typeof input === "string" ? "\r" : "\r".charCodeAt();
      if (input[input.length - 1] === LF) {
        input = input.slice(0, input.length - 1);
      }
      if (input[input.length - 1] === CR) {
        input = input.slice(0, input.length - 1);
      }
      return input;
    };
  }
});

// node_modules/npm-run-path/index.js
var require_npm_run_path = __commonJS({
  "node_modules/npm-run-path/index.js"(exports, module) {
    "use strict";
    var path = __require("path");
    var pathKey = require_path_key();
    var npmRunPath = (options) => {
      options = {
        cwd: process.cwd(),
        path: process.env[pathKey()],
        execPath: process.execPath,
        ...options
      };
      let previous;
      let cwdPath = path.resolve(options.cwd);
      const result = [];
      while (previous !== cwdPath) {
        result.push(path.join(cwdPath, "node_modules/.bin"));
        previous = cwdPath;
        cwdPath = path.resolve(cwdPath, "..");
      }
      const execPathDir = path.resolve(options.cwd, options.execPath, "..");
      result.push(execPathDir);
      return result.concat(options.path).join(path.delimiter);
    };
    module.exports = npmRunPath;
    module.exports.default = npmRunPath;
    module.exports.env = (options) => {
      options = {
        env: process.env,
        ...options
      };
      const env = { ...options.env };
      const path2 = pathKey({ env });
      options.path = env[path2];
      env[path2] = module.exports(options);
      return env;
    };
  }
});

// node_modules/mimic-fn/index.js
var require_mimic_fn = __commonJS({
  "node_modules/mimic-fn/index.js"(exports, module) {
    "use strict";
    var mimicFn = (to, from) => {
      for (const prop of Reflect.ownKeys(from)) {
        Object.defineProperty(to, prop, Object.getOwnPropertyDescriptor(from, prop));
      }
      return to;
    };
    module.exports = mimicFn;
    module.exports.default = mimicFn;
  }
});

// node_modules/onetime/index.js
var require_onetime = __commonJS({
  "node_modules/onetime/index.js"(exports, module) {
    "use strict";
    var mimicFn = require_mimic_fn();
    var calledFunctions = /* @__PURE__ */ new WeakMap();
    var onetime = (function_, options = {}) => {
      if (typeof function_ !== "function") {
        throw new TypeError("Expected a function");
      }
      let returnValue;
      let callCount = 0;
      const functionName = function_.displayName || function_.name || "<anonymous>";
      const onetime2 = function(...arguments_) {
        calledFunctions.set(onetime2, ++callCount);
        if (callCount === 1) {
          returnValue = function_.apply(this, arguments_);
          function_ = null;
        } else if (options.throw === true) {
          throw new Error(`Function \`${functionName}\` can only be called once`);
        }
        return returnValue;
      };
      mimicFn(onetime2, function_);
      calledFunctions.set(onetime2, callCount);
      return onetime2;
    };
    module.exports = onetime;
    module.exports.default = onetime;
    module.exports.callCount = (function_) => {
      if (!calledFunctions.has(function_)) {
        throw new Error(`The given function \`${function_.name}\` is not wrapped by the \`onetime\` package`);
      }
      return calledFunctions.get(function_);
    };
  }
});

// node_modules/human-signals/build/src/core.js
var require_core = __commonJS({
  "node_modules/human-signals/build/src/core.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.SIGNALS = void 0;
    var SIGNALS = [
      {
        name: "SIGHUP",
        number: 1,
        action: "terminate",
        description: "Terminal closed",
        standard: "posix"
      },
      {
        name: "SIGINT",
        number: 2,
        action: "terminate",
        description: "User interruption with CTRL-C",
        standard: "ansi"
      },
      {
        name: "SIGQUIT",
        number: 3,
        action: "core",
        description: "User interruption with CTRL-\\",
        standard: "posix"
      },
      {
        name: "SIGILL",
        number: 4,
        action: "core",
        description: "Invalid machine instruction",
        standard: "ansi"
      },
      {
        name: "SIGTRAP",
        number: 5,
        action: "core",
        description: "Debugger breakpoint",
        standard: "posix"
      },
      {
        name: "SIGABRT",
        number: 6,
        action: "core",
        description: "Aborted",
        standard: "ansi"
      },
      {
        name: "SIGIOT",
        number: 6,
        action: "core",
        description: "Aborted",
        standard: "bsd"
      },
      {
        name: "SIGBUS",
        number: 7,
        action: "core",
        description: "Bus error due to misaligned, non-existing address or paging error",
        standard: "bsd"
      },
      {
        name: "SIGEMT",
        number: 7,
        action: "terminate",
        description: "Command should be emulated but is not implemented",
        standard: "other"
      },
      {
        name: "SIGFPE",
        number: 8,
        action: "core",
        description: "Floating point arithmetic error",
        standard: "ansi"
      },
      {
        name: "SIGKILL",
        number: 9,
        action: "terminate",
        description: "Forced termination",
        standard: "posix",
        forced: true
      },
      {
        name: "SIGUSR1",
        number: 10,
        action: "terminate",
        description: "Application-specific signal",
        standard: "posix"
      },
      {
        name: "SIGSEGV",
        number: 11,
        action: "core",
        description: "Segmentation fault",
        standard: "ansi"
      },
      {
        name: "SIGUSR2",
        number: 12,
        action: "terminate",
        description: "Application-specific signal",
        standard: "posix"
      },
      {
        name: "SIGPIPE",
        number: 13,
        action: "terminate",
        description: "Broken pipe or socket",
        standard: "posix"
      },
      {
        name: "SIGALRM",
        number: 14,
        action: "terminate",
        description: "Timeout or timer",
        standard: "posix"
      },
      {
        name: "SIGTERM",
        number: 15,
        action: "terminate",
        description: "Termination",
        standard: "ansi"
      },
      {
        name: "SIGSTKFLT",
        number: 16,
        action: "terminate",
        description: "Stack is empty or overflowed",
        standard: "other"
      },
      {
        name: "SIGCHLD",
        number: 17,
        action: "ignore",
        description: "Child process terminated, paused or unpaused",
        standard: "posix"
      },
      {
        name: "SIGCLD",
        number: 17,
        action: "ignore",
        description: "Child process terminated, paused or unpaused",
        standard: "other"
      },
      {
        name: "SIGCONT",
        number: 18,
        action: "unpause",
        description: "Unpaused",
        standard: "posix",
        forced: true
      },
      {
        name: "SIGSTOP",
        number: 19,
        action: "pause",
        description: "Paused",
        standard: "posix",
        forced: true
      },
      {
        name: "SIGTSTP",
        number: 20,
        action: "pause",
        description: 'Paused using CTRL-Z or "suspend"',
        standard: "posix"
      },
      {
        name: "SIGTTIN",
        number: 21,
        action: "pause",
        description: "Background process cannot read terminal input",
        standard: "posix"
      },
      {
        name: "SIGBREAK",
        number: 21,
        action: "terminate",
        description: "User interruption with CTRL-BREAK",
        standard: "other"
      },
      {
        name: "SIGTTOU",
        number: 22,
        action: "pause",
        description: "Background process cannot write to terminal output",
        standard: "posix"
      },
      {
        name: "SIGURG",
        number: 23,
        action: "ignore",
        description: "Socket received out-of-band data",
        standard: "bsd"
      },
      {
        name: "SIGXCPU",
        number: 24,
        action: "core",
        description: "Process timed out",
        standard: "bsd"
      },
      {
        name: "SIGXFSZ",
        number: 25,
        action: "core",
        description: "File too big",
        standard: "bsd"
      },
      {
        name: "SIGVTALRM",
        number: 26,
        action: "terminate",
        description: "Timeout or timer",
        standard: "bsd"
      },
      {
        name: "SIGPROF",
        number: 27,
        action: "terminate",
        description: "Timeout or timer",
        standard: "bsd"
      },
      {
        name: "SIGWINCH",
        number: 28,
        action: "ignore",
        description: "Terminal window size changed",
        standard: "bsd"
      },
      {
        name: "SIGIO",
        number: 29,
        action: "terminate",
        description: "I/O is available",
        standard: "other"
      },
      {
        name: "SIGPOLL",
        number: 29,
        action: "terminate",
        description: "Watched event",
        standard: "other"
      },
      {
        name: "SIGINFO",
        number: 29,
        action: "ignore",
        description: "Request for process information",
        standard: "other"
      },
      {
        name: "SIGPWR",
        number: 30,
        action: "terminate",
        description: "Device running out of power",
        standard: "systemv"
      },
      {
        name: "SIGSYS",
        number: 31,
        action: "core",
        description: "Invalid system call",
        standard: "other"
      },
      {
        name: "SIGUNUSED",
        number: 31,
        action: "terminate",
        description: "Invalid system call",
        standard: "other"
      }
    ];
    exports.SIGNALS = SIGNALS;
  }
});

// node_modules/human-signals/build/src/realtime.js
var require_realtime = __commonJS({
  "node_modules/human-signals/build/src/realtime.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.SIGRTMAX = exports.getRealtimeSignals = void 0;
    var getRealtimeSignals = function() {
      const length = SIGRTMAX - SIGRTMIN + 1;
      return Array.from({ length }, getRealtimeSignal);
    };
    exports.getRealtimeSignals = getRealtimeSignals;
    var getRealtimeSignal = function(value, index) {
      return {
        name: `SIGRT${index + 1}`,
        number: SIGRTMIN + index,
        action: "terminate",
        description: "Application-specific signal (realtime)",
        standard: "posix"
      };
    };
    var SIGRTMIN = 34;
    var SIGRTMAX = 64;
    exports.SIGRTMAX = SIGRTMAX;
  }
});

// node_modules/human-signals/build/src/signals.js
var require_signals = __commonJS({
  "node_modules/human-signals/build/src/signals.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.getSignals = void 0;
    var _os = __require("os");
    var _core = require_core();
    var _realtime = require_realtime();
    var getSignals = function() {
      const realtimeSignals = (0, _realtime.getRealtimeSignals)();
      const signals = [..._core.SIGNALS, ...realtimeSignals].map(normalizeSignal);
      return signals;
    };
    exports.getSignals = getSignals;
    var normalizeSignal = function({
      name,
      number: defaultNumber,
      description,
      action,
      forced = false,
      standard
    }) {
      const {
        signals: { [name]: constantSignal }
      } = _os.constants;
      const supported = constantSignal !== void 0;
      const number = supported ? constantSignal : defaultNumber;
      return { name, number, description, supported, action, forced, standard };
    };
  }
});

// node_modules/human-signals/build/src/main.js
var require_main = __commonJS({
  "node_modules/human-signals/build/src/main.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.signalsByNumber = exports.signalsByName = void 0;
    var _os = __require("os");
    var _signals = require_signals();
    var _realtime = require_realtime();
    var getSignalsByName = function() {
      const signals = (0, _signals.getSignals)();
      return signals.reduce(getSignalByName, {});
    };
    var getSignalByName = function(signalByNameMemo, { name, number, description, supported, action, forced, standard }) {
      return {
        ...signalByNameMemo,
        [name]: { name, number, description, supported, action, forced, standard }
      };
    };
    var signalsByName = getSignalsByName();
    exports.signalsByName = signalsByName;
    var getSignalsByNumber = function() {
      const signals = (0, _signals.getSignals)();
      const length = _realtime.SIGRTMAX + 1;
      const signalsA = Array.from({ length }, (value, number) => getSignalByNumber(number, signals));
      return Object.assign({}, ...signalsA);
    };
    var getSignalByNumber = function(number, signals) {
      const signal = findSignalByNumber(number, signals);
      if (signal === void 0) {
        return {};
      }
      const { name, description, supported, action, forced, standard } = signal;
      return {
        [number]: {
          name,
          number,
          description,
          supported,
          action,
          forced,
          standard
        }
      };
    };
    var findSignalByNumber = function(number, signals) {
      const signal = signals.find(({ name }) => _os.constants.signals[name] === number);
      if (signal !== void 0) {
        return signal;
      }
      return signals.find((signalA) => signalA.number === number);
    };
    var signalsByNumber = getSignalsByNumber();
    exports.signalsByNumber = signalsByNumber;
  }
});

// node_modules/execa/lib/error.js
var require_error = __commonJS({
  "node_modules/execa/lib/error.js"(exports, module) {
    "use strict";
    var { signalsByName } = require_main();
    var getErrorPrefix = ({ timedOut, timeout, errorCode, signal, signalDescription, exitCode, isCanceled }) => {
      if (timedOut) {
        return `timed out after ${timeout} milliseconds`;
      }
      if (isCanceled) {
        return "was canceled";
      }
      if (errorCode !== void 0) {
        return `failed with ${errorCode}`;
      }
      if (signal !== void 0) {
        return `was killed with ${signal} (${signalDescription})`;
      }
      if (exitCode !== void 0) {
        return `failed with exit code ${exitCode}`;
      }
      return "failed";
    };
    var makeError = ({
      stdout,
      stderr,
      all,
      error,
      signal,
      exitCode,
      command,
      escapedCommand,
      timedOut,
      isCanceled,
      killed,
      parsed: { options: { timeout } }
    }) => {
      exitCode = exitCode === null ? void 0 : exitCode;
      signal = signal === null ? void 0 : signal;
      const signalDescription = signal === void 0 ? void 0 : signalsByName[signal].description;
      const errorCode = error && error.code;
      const prefix = getErrorPrefix({ timedOut, timeout, errorCode, signal, signalDescription, exitCode, isCanceled });
      const execaMessage = `Command ${prefix}: ${command}`;
      const isError = Object.prototype.toString.call(error) === "[object Error]";
      const shortMessage = isError ? `${execaMessage}
${error.message}` : execaMessage;
      const message = [shortMessage, stderr, stdout].filter(Boolean).join("\n");
      if (isError) {
        error.originalMessage = error.message;
        error.message = message;
      } else {
        error = new Error(message);
      }
      error.shortMessage = shortMessage;
      error.command = command;
      error.escapedCommand = escapedCommand;
      error.exitCode = exitCode;
      error.signal = signal;
      error.signalDescription = signalDescription;
      error.stdout = stdout;
      error.stderr = stderr;
      if (all !== void 0) {
        error.all = all;
      }
      if ("bufferedData" in error) {
        delete error.bufferedData;
      }
      error.failed = true;
      error.timedOut = Boolean(timedOut);
      error.isCanceled = isCanceled;
      error.killed = killed && !timedOut;
      return error;
    };
    module.exports = makeError;
  }
});

// node_modules/execa/lib/stdio.js
var require_stdio = __commonJS({
  "node_modules/execa/lib/stdio.js"(exports, module) {
    "use strict";
    var aliases = ["stdin", "stdout", "stderr"];
    var hasAlias = (options) => aliases.some((alias) => options[alias] !== void 0);
    var normalizeStdio = (options) => {
      if (!options) {
        return;
      }
      const { stdio } = options;
      if (stdio === void 0) {
        return aliases.map((alias) => options[alias]);
      }
      if (hasAlias(options)) {
        throw new Error(`It's not possible to provide \`stdio\` in combination with one of ${aliases.map((alias) => `\`${alias}\``).join(", ")}`);
      }
      if (typeof stdio === "string") {
        return stdio;
      }
      if (!Array.isArray(stdio)) {
        throw new TypeError(`Expected \`stdio\` to be of type \`string\` or \`Array\`, got \`${typeof stdio}\``);
      }
      const length = Math.max(stdio.length, aliases.length);
      return Array.from({ length }, (value, index) => stdio[index]);
    };
    module.exports = normalizeStdio;
    module.exports.node = (options) => {
      const stdio = normalizeStdio(options);
      if (stdio === "ipc") {
        return "ipc";
      }
      if (stdio === void 0 || typeof stdio === "string") {
        return [stdio, stdio, stdio, "ipc"];
      }
      if (stdio.includes("ipc")) {
        return stdio;
      }
      return [...stdio, "ipc"];
    };
  }
});

// node_modules/signal-exit/signals.js
var require_signals2 = __commonJS({
  "node_modules/signal-exit/signals.js"(exports, module) {
    module.exports = [
      "SIGABRT",
      "SIGALRM",
      "SIGHUP",
      "SIGINT",
      "SIGTERM"
    ];
    if (process.platform !== "win32") {
      module.exports.push(
        "SIGVTALRM",
        "SIGXCPU",
        "SIGXFSZ",
        "SIGUSR2",
        "SIGTRAP",
        "SIGSYS",
        "SIGQUIT",
        "SIGIOT"
        // should detect profiler and enable/disable accordingly.
        // see #21
        // 'SIGPROF'
      );
    }
    if (process.platform === "linux") {
      module.exports.push(
        "SIGIO",
        "SIGPOLL",
        "SIGPWR",
        "SIGSTKFLT",
        "SIGUNUSED"
      );
    }
  }
});

// node_modules/signal-exit/index.js
var require_signal_exit = __commonJS({
  "node_modules/signal-exit/index.js"(exports, module) {
    var process2 = global.process;
    var processOk = function(process3) {
      return process3 && typeof process3 === "object" && typeof process3.removeListener === "function" && typeof process3.emit === "function" && typeof process3.reallyExit === "function" && typeof process3.listeners === "function" && typeof process3.kill === "function" && typeof process3.pid === "number" && typeof process3.on === "function";
    };
    if (!processOk(process2)) {
      module.exports = function() {
        return function() {
        };
      };
    } else {
      assert = __require("assert");
      signals = require_signals2();
      isWin = /^win/i.test(process2.platform);
      EE = __require("events");
      if (typeof EE !== "function") {
        EE = EE.EventEmitter;
      }
      if (process2.__signal_exit_emitter__) {
        emitter = process2.__signal_exit_emitter__;
      } else {
        emitter = process2.__signal_exit_emitter__ = new EE();
        emitter.count = 0;
        emitter.emitted = {};
      }
      if (!emitter.infinite) {
        emitter.setMaxListeners(Infinity);
        emitter.infinite = true;
      }
      module.exports = function(cb, opts) {
        if (!processOk(global.process)) {
          return function() {
          };
        }
        assert.equal(typeof cb, "function", "a callback must be provided for exit handler");
        if (loaded === false) {
          load();
        }
        var ev = "exit";
        if (opts && opts.alwaysLast) {
          ev = "afterexit";
        }
        var remove = function() {
          emitter.removeListener(ev, cb);
          if (emitter.listeners("exit").length === 0 && emitter.listeners("afterexit").length === 0) {
            unload();
          }
        };
        emitter.on(ev, cb);
        return remove;
      };
      unload = function unload2() {
        if (!loaded || !processOk(global.process)) {
          return;
        }
        loaded = false;
        signals.forEach(function(sig) {
          try {
            process2.removeListener(sig, sigListeners[sig]);
          } catch (er) {
          }
        });
        process2.emit = originalProcessEmit;
        process2.reallyExit = originalProcessReallyExit;
        emitter.count -= 1;
      };
      module.exports.unload = unload;
      emit = function emit2(event, code, signal) {
        if (emitter.emitted[event]) {
          return;
        }
        emitter.emitted[event] = true;
        emitter.emit(event, code, signal);
      };
      sigListeners = {};
      signals.forEach(function(sig) {
        sigListeners[sig] = function listener() {
          if (!processOk(global.process)) {
            return;
          }
          var listeners = process2.listeners(sig);
          if (listeners.length === emitter.count) {
            unload();
            emit("exit", null, sig);
            emit("afterexit", null, sig);
            if (isWin && sig === "SIGHUP") {
              sig = "SIGINT";
            }
            process2.kill(process2.pid, sig);
          }
        };
      });
      module.exports.signals = function() {
        return signals;
      };
      loaded = false;
      load = function load2() {
        if (loaded || !processOk(global.process)) {
          return;
        }
        loaded = true;
        emitter.count += 1;
        signals = signals.filter(function(sig) {
          try {
            process2.on(sig, sigListeners[sig]);
            return true;
          } catch (er) {
            return false;
          }
        });
        process2.emit = processEmit;
        process2.reallyExit = processReallyExit;
      };
      module.exports.load = load;
      originalProcessReallyExit = process2.reallyExit;
      processReallyExit = function processReallyExit2(code) {
        if (!processOk(global.process)) {
          return;
        }
        process2.exitCode = code || /* istanbul ignore next */
        0;
        emit("exit", process2.exitCode, null);
        emit("afterexit", process2.exitCode, null);
        originalProcessReallyExit.call(process2, process2.exitCode);
      };
      originalProcessEmit = process2.emit;
      processEmit = function processEmit2(ev, arg) {
        if (ev === "exit" && processOk(global.process)) {
          if (arg !== void 0) {
            process2.exitCode = arg;
          }
          var ret = originalProcessEmit.apply(this, arguments);
          emit("exit", process2.exitCode, null);
          emit("afterexit", process2.exitCode, null);
          return ret;
        } else {
          return originalProcessEmit.apply(this, arguments);
        }
      };
    }
    var assert;
    var signals;
    var isWin;
    var EE;
    var emitter;
    var unload;
    var emit;
    var sigListeners;
    var loaded;
    var load;
    var originalProcessReallyExit;
    var processReallyExit;
    var originalProcessEmit;
    var processEmit;
  }
});

// node_modules/execa/lib/kill.js
var require_kill = __commonJS({
  "node_modules/execa/lib/kill.js"(exports, module) {
    "use strict";
    var os = __require("os");
    var onExit = require_signal_exit();
    var DEFAULT_FORCE_KILL_TIMEOUT = 1e3 * 5;
    var spawnedKill = (kill, signal = "SIGTERM", options = {}) => {
      const killResult = kill(signal);
      setKillTimeout(kill, signal, options, killResult);
      return killResult;
    };
    var setKillTimeout = (kill, signal, options, killResult) => {
      if (!shouldForceKill(signal, options, killResult)) {
        return;
      }
      const timeout = getForceKillAfterTimeout(options);
      const t = setTimeout(() => {
        kill("SIGKILL");
      }, timeout);
      if (t.unref) {
        t.unref();
      }
    };
    var shouldForceKill = (signal, { forceKillAfterTimeout }, killResult) => {
      return isSigterm(signal) && forceKillAfterTimeout !== false && killResult;
    };
    var isSigterm = (signal) => {
      return signal === os.constants.signals.SIGTERM || typeof signal === "string" && signal.toUpperCase() === "SIGTERM";
    };
    var getForceKillAfterTimeout = ({ forceKillAfterTimeout = true }) => {
      if (forceKillAfterTimeout === true) {
        return DEFAULT_FORCE_KILL_TIMEOUT;
      }
      if (!Number.isFinite(forceKillAfterTimeout) || forceKillAfterTimeout < 0) {
        throw new TypeError(`Expected the \`forceKillAfterTimeout\` option to be a non-negative integer, got \`${forceKillAfterTimeout}\` (${typeof forceKillAfterTimeout})`);
      }
      return forceKillAfterTimeout;
    };
    var spawnedCancel = (spawned, context) => {
      const killResult = spawned.kill();
      if (killResult) {
        context.isCanceled = true;
      }
    };
    var timeoutKill = (spawned, signal, reject) => {
      spawned.kill(signal);
      reject(Object.assign(new Error("Timed out"), { timedOut: true, signal }));
    };
    var setupTimeout = (spawned, { timeout, killSignal = "SIGTERM" }, spawnedPromise) => {
      if (timeout === 0 || timeout === void 0) {
        return spawnedPromise;
      }
      let timeoutId;
      const timeoutPromise = new Promise((resolve, reject) => {
        timeoutId = setTimeout(() => {
          timeoutKill(spawned, killSignal, reject);
        }, timeout);
      });
      const safeSpawnedPromise = spawnedPromise.finally(() => {
        clearTimeout(timeoutId);
      });
      return Promise.race([timeoutPromise, safeSpawnedPromise]);
    };
    var validateTimeout = ({ timeout }) => {
      if (timeout !== void 0 && (!Number.isFinite(timeout) || timeout < 0)) {
        throw new TypeError(`Expected the \`timeout\` option to be a non-negative integer, got \`${timeout}\` (${typeof timeout})`);
      }
    };
    var setExitHandler = async (spawned, { cleanup, detached }, timedPromise) => {
      if (!cleanup || detached) {
        return timedPromise;
      }
      const removeExitHandler = onExit(() => {
        spawned.kill();
      });
      return timedPromise.finally(() => {
        removeExitHandler();
      });
    };
    module.exports = {
      spawnedKill,
      spawnedCancel,
      setupTimeout,
      validateTimeout,
      setExitHandler
    };
  }
});

// node_modules/is-stream/index.js
var require_is_stream = __commonJS({
  "node_modules/is-stream/index.js"(exports, module) {
    "use strict";
    var isStream = (stream) => stream !== null && typeof stream === "object" && typeof stream.pipe === "function";
    isStream.writable = (stream) => isStream(stream) && stream.writable !== false && typeof stream._write === "function" && typeof stream._writableState === "object";
    isStream.readable = (stream) => isStream(stream) && stream.readable !== false && typeof stream._read === "function" && typeof stream._readableState === "object";
    isStream.duplex = (stream) => isStream.writable(stream) && isStream.readable(stream);
    isStream.transform = (stream) => isStream.duplex(stream) && typeof stream._transform === "function";
    module.exports = isStream;
  }
});

// node_modules/get-stream/buffer-stream.js
var require_buffer_stream = __commonJS({
  "node_modules/get-stream/buffer-stream.js"(exports, module) {
    "use strict";
    var { PassThrough: PassThroughStream } = __require("stream");
    module.exports = (options) => {
      options = { ...options };
      const { array } = options;
      let { encoding } = options;
      const isBuffer = encoding === "buffer";
      let objectMode = false;
      if (array) {
        objectMode = !(encoding || isBuffer);
      } else {
        encoding = encoding || "utf8";
      }
      if (isBuffer) {
        encoding = null;
      }
      const stream = new PassThroughStream({ objectMode });
      if (encoding) {
        stream.setEncoding(encoding);
      }
      let length = 0;
      const chunks = [];
      stream.on("data", (chunk) => {
        chunks.push(chunk);
        if (objectMode) {
          length = chunks.length;
        } else {
          length += chunk.length;
        }
      });
      stream.getBufferedValue = () => {
        if (array) {
          return chunks;
        }
        return isBuffer ? Buffer.concat(chunks, length) : chunks.join("");
      };
      stream.getBufferedLength = () => length;
      return stream;
    };
  }
});

// node_modules/get-stream/index.js
var require_get_stream = __commonJS({
  "node_modules/get-stream/index.js"(exports, module) {
    "use strict";
    var { constants: BufferConstants } = __require("buffer");
    var stream = __require("stream");
    var { promisify } = __require("util");
    var bufferStream = require_buffer_stream();
    var streamPipelinePromisified = promisify(stream.pipeline);
    var MaxBufferError = class extends Error {
      constructor() {
        super("maxBuffer exceeded");
        this.name = "MaxBufferError";
      }
    };
    async function getStream(inputStream, options) {
      if (!inputStream) {
        throw new Error("Expected a stream");
      }
      options = {
        maxBuffer: Infinity,
        ...options
      };
      const { maxBuffer } = options;
      const stream2 = bufferStream(options);
      await new Promise((resolve, reject) => {
        const rejectPromise = (error) => {
          if (error && stream2.getBufferedLength() <= BufferConstants.MAX_LENGTH) {
            error.bufferedData = stream2.getBufferedValue();
          }
          reject(error);
        };
        (async () => {
          try {
            await streamPipelinePromisified(inputStream, stream2);
            resolve();
          } catch (error) {
            rejectPromise(error);
          }
        })();
        stream2.on("data", () => {
          if (stream2.getBufferedLength() > maxBuffer) {
            rejectPromise(new MaxBufferError());
          }
        });
      });
      return stream2.getBufferedValue();
    }
    module.exports = getStream;
    module.exports.buffer = (stream2, options) => getStream(stream2, { ...options, encoding: "buffer" });
    module.exports.array = (stream2, options) => getStream(stream2, { ...options, array: true });
    module.exports.MaxBufferError = MaxBufferError;
  }
});

// node_modules/merge-stream/index.js
var require_merge_stream = __commonJS({
  "node_modules/merge-stream/index.js"(exports, module) {
    "use strict";
    var { PassThrough } = __require("stream");
    module.exports = function() {
      var sources = [];
      var output = new PassThrough({ objectMode: true });
      output.setMaxListeners(0);
      output.add = add;
      output.isEmpty = isEmpty;
      output.on("unpipe", remove);
      Array.prototype.slice.call(arguments).forEach(add);
      return output;
      function add(source) {
        if (Array.isArray(source)) {
          source.forEach(add);
          return this;
        }
        sources.push(source);
        source.once("end", remove.bind(null, source));
        source.once("error", output.emit.bind(output, "error"));
        source.pipe(output, { end: false });
        return this;
      }
      function isEmpty() {
        return sources.length == 0;
      }
      function remove(source) {
        sources = sources.filter(function(it) {
          return it !== source;
        });
        if (!sources.length && output.readable) {
          output.end();
        }
      }
    };
  }
});

// node_modules/execa/lib/stream.js
var require_stream = __commonJS({
  "node_modules/execa/lib/stream.js"(exports, module) {
    "use strict";
    var isStream = require_is_stream();
    var getStream = require_get_stream();
    var mergeStream = require_merge_stream();
    var handleInput = (spawned, input) => {
      if (input === void 0 || spawned.stdin === void 0) {
        return;
      }
      if (isStream(input)) {
        input.pipe(spawned.stdin);
      } else {
        spawned.stdin.end(input);
      }
    };
    var makeAllStream = (spawned, { all }) => {
      if (!all || !spawned.stdout && !spawned.stderr) {
        return;
      }
      const mixed = mergeStream();
      if (spawned.stdout) {
        mixed.add(spawned.stdout);
      }
      if (spawned.stderr) {
        mixed.add(spawned.stderr);
      }
      return mixed;
    };
    var getBufferedData = async (stream, streamPromise) => {
      if (!stream) {
        return;
      }
      stream.destroy();
      try {
        return await streamPromise;
      } catch (error) {
        return error.bufferedData;
      }
    };
    var getStreamPromise = (stream, { encoding, buffer, maxBuffer }) => {
      if (!stream || !buffer) {
        return;
      }
      if (encoding) {
        return getStream(stream, { encoding, maxBuffer });
      }
      return getStream.buffer(stream, { maxBuffer });
    };
    var getSpawnedResult = async ({ stdout, stderr, all }, { encoding, buffer, maxBuffer }, processDone) => {
      const stdoutPromise = getStreamPromise(stdout, { encoding, buffer, maxBuffer });
      const stderrPromise = getStreamPromise(stderr, { encoding, buffer, maxBuffer });
      const allPromise = getStreamPromise(all, { encoding, buffer, maxBuffer: maxBuffer * 2 });
      try {
        return await Promise.all([processDone, stdoutPromise, stderrPromise, allPromise]);
      } catch (error) {
        return Promise.all([
          { error, signal: error.signal, timedOut: error.timedOut },
          getBufferedData(stdout, stdoutPromise),
          getBufferedData(stderr, stderrPromise),
          getBufferedData(all, allPromise)
        ]);
      }
    };
    var validateInputSync = ({ input }) => {
      if (isStream(input)) {
        throw new TypeError("The `input` option cannot be a stream in sync mode");
      }
    };
    module.exports = {
      handleInput,
      makeAllStream,
      getSpawnedResult,
      validateInputSync
    };
  }
});

// node_modules/execa/lib/promise.js
var require_promise = __commonJS({
  "node_modules/execa/lib/promise.js"(exports, module) {
    "use strict";
    var nativePromisePrototype = (async () => {
    })().constructor.prototype;
    var descriptors = ["then", "catch", "finally"].map((property) => [
      property,
      Reflect.getOwnPropertyDescriptor(nativePromisePrototype, property)
    ]);
    var mergePromise = (spawned, promise) => {
      for (const [property, descriptor] of descriptors) {
        const value = typeof promise === "function" ? (...args) => Reflect.apply(descriptor.value, promise(), args) : descriptor.value.bind(promise);
        Reflect.defineProperty(spawned, property, { ...descriptor, value });
      }
      return spawned;
    };
    var getSpawnedPromise = (spawned) => {
      return new Promise((resolve, reject) => {
        spawned.on("exit", (exitCode, signal) => {
          resolve({ exitCode, signal });
        });
        spawned.on("error", (error) => {
          reject(error);
        });
        if (spawned.stdin) {
          spawned.stdin.on("error", (error) => {
            reject(error);
          });
        }
      });
    };
    module.exports = {
      mergePromise,
      getSpawnedPromise
    };
  }
});

// node_modules/execa/lib/command.js
var require_command = __commonJS({
  "node_modules/execa/lib/command.js"(exports, module) {
    "use strict";
    var normalizeArgs = (file, args = []) => {
      if (!Array.isArray(args)) {
        return [file];
      }
      return [file, ...args];
    };
    var NO_ESCAPE_REGEXP = /^[\w.-]+$/;
    var DOUBLE_QUOTES_REGEXP = /"/g;
    var escapeArg = (arg) => {
      if (typeof arg !== "string" || NO_ESCAPE_REGEXP.test(arg)) {
        return arg;
      }
      return `"${arg.replace(DOUBLE_QUOTES_REGEXP, '\\"')}"`;
    };
    var joinCommand = (file, args) => {
      return normalizeArgs(file, args).join(" ");
    };
    var getEscapedCommand = (file, args) => {
      return normalizeArgs(file, args).map((arg) => escapeArg(arg)).join(" ");
    };
    var SPACES_REGEXP = / +/g;
    var parseCommand = (command) => {
      const tokens = [];
      for (const token of command.trim().split(SPACES_REGEXP)) {
        const previousToken = tokens[tokens.length - 1];
        if (previousToken && previousToken.endsWith("\\")) {
          tokens[tokens.length - 1] = `${previousToken.slice(0, -1)} ${token}`;
        } else {
          tokens.push(token);
        }
      }
      return tokens;
    };
    module.exports = {
      joinCommand,
      getEscapedCommand,
      parseCommand
    };
  }
});

// node_modules/execa/index.js
var require_execa = __commonJS({
  "node_modules/execa/index.js"(exports, module) {
    "use strict";
    var path = __require("path");
    var childProcess = __require("child_process");
    var crossSpawn = require_cross_spawn();
    var stripFinalNewline = require_strip_final_newline();
    var npmRunPath = require_npm_run_path();
    var onetime = require_onetime();
    var makeError = require_error();
    var normalizeStdio = require_stdio();
    var { spawnedKill, spawnedCancel, setupTimeout, validateTimeout, setExitHandler } = require_kill();
    var { handleInput, getSpawnedResult, makeAllStream, validateInputSync } = require_stream();
    var { mergePromise, getSpawnedPromise } = require_promise();
    var { joinCommand, parseCommand, getEscapedCommand } = require_command();
    var DEFAULT_MAX_BUFFER = 1e3 * 1e3 * 100;
    var getEnv3 = ({ env: envOption, extendEnv, preferLocal, localDir, execPath }) => {
      const env = extendEnv ? { ...process.env, ...envOption } : envOption;
      if (preferLocal) {
        return npmRunPath.env({ env, cwd: localDir, execPath });
      }
      return env;
    };
    var handleArguments = (file, args, options = {}) => {
      const parsed = crossSpawn._parse(file, args, options);
      file = parsed.command;
      args = parsed.args;
      options = parsed.options;
      options = {
        maxBuffer: DEFAULT_MAX_BUFFER,
        buffer: true,
        stripFinalNewline: true,
        extendEnv: true,
        preferLocal: false,
        localDir: options.cwd || process.cwd(),
        execPath: process.execPath,
        encoding: "utf8",
        reject: true,
        cleanup: true,
        all: false,
        windowsHide: true,
        ...options
      };
      options.env = getEnv3(options);
      options.stdio = normalizeStdio(options);
      if (process.platform === "win32" && path.basename(file, ".exe") === "cmd") {
        args.unshift("/q");
      }
      return { file, args, options, parsed };
    };
    var handleOutput = (options, value, error) => {
      if (typeof value !== "string" && !Buffer.isBuffer(value)) {
        return error === void 0 ? void 0 : "";
      }
      if (options.stripFinalNewline) {
        return stripFinalNewline(value);
      }
      return value;
    };
    var execa = (file, args, options) => {
      const parsed = handleArguments(file, args, options);
      const command = joinCommand(file, args);
      const escapedCommand = getEscapedCommand(file, args);
      validateTimeout(parsed.options);
      let spawned;
      try {
        spawned = childProcess.spawn(parsed.file, parsed.args, parsed.options);
      } catch (error) {
        const dummySpawned = new childProcess.ChildProcess();
        const errorPromise = Promise.reject(makeError({
          error,
          stdout: "",
          stderr: "",
          all: "",
          command,
          escapedCommand,
          parsed,
          timedOut: false,
          isCanceled: false,
          killed: false
        }));
        return mergePromise(dummySpawned, errorPromise);
      }
      const spawnedPromise = getSpawnedPromise(spawned);
      const timedPromise = setupTimeout(spawned, parsed.options, spawnedPromise);
      const processDone = setExitHandler(spawned, parsed.options, timedPromise);
      const context = { isCanceled: false };
      spawned.kill = spawnedKill.bind(null, spawned.kill.bind(spawned));
      spawned.cancel = spawnedCancel.bind(null, spawned, context);
      const handlePromise = async () => {
        const [{ error, exitCode, signal, timedOut }, stdoutResult, stderrResult, allResult] = await getSpawnedResult(spawned, parsed.options, processDone);
        const stdout = handleOutput(parsed.options, stdoutResult);
        const stderr = handleOutput(parsed.options, stderrResult);
        const all = handleOutput(parsed.options, allResult);
        if (error || exitCode !== 0 || signal !== null) {
          const returnedError = makeError({
            error,
            exitCode,
            signal,
            stdout,
            stderr,
            all,
            command,
            escapedCommand,
            parsed,
            timedOut,
            isCanceled: context.isCanceled,
            killed: spawned.killed
          });
          if (!parsed.options.reject) {
            return returnedError;
          }
          throw returnedError;
        }
        return {
          command,
          escapedCommand,
          exitCode: 0,
          stdout,
          stderr,
          all,
          failed: false,
          timedOut: false,
          isCanceled: false,
          killed: false
        };
      };
      const handlePromiseOnce = onetime(handlePromise);
      handleInput(spawned, parsed.options.input);
      spawned.all = makeAllStream(spawned, parsed.options);
      return mergePromise(spawned, handlePromiseOnce);
    };
    module.exports = execa;
    module.exports.sync = (file, args, options) => {
      const parsed = handleArguments(file, args, options);
      const command = joinCommand(file, args);
      const escapedCommand = getEscapedCommand(file, args);
      validateInputSync(parsed.options);
      let result;
      try {
        result = childProcess.spawnSync(parsed.file, parsed.args, parsed.options);
      } catch (error) {
        throw makeError({
          error,
          stdout: "",
          stderr: "",
          all: "",
          command,
          escapedCommand,
          parsed,
          timedOut: false,
          isCanceled: false,
          killed: false
        });
      }
      const stdout = handleOutput(parsed.options, result.stdout, result.error);
      const stderr = handleOutput(parsed.options, result.stderr, result.error);
      if (result.error || result.status !== 0 || result.signal !== null) {
        const error = makeError({
          stdout,
          stderr,
          error: result.error,
          signal: result.signal,
          exitCode: result.status,
          command,
          escapedCommand,
          parsed,
          timedOut: result.error && result.error.code === "ETIMEDOUT",
          isCanceled: false,
          killed: result.signal !== null
        });
        if (!parsed.options.reject) {
          return error;
        }
        throw error;
      }
      return {
        command,
        escapedCommand,
        exitCode: 0,
        stdout,
        stderr,
        failed: false,
        timedOut: false,
        isCanceled: false,
        killed: false
      };
    };
    module.exports.command = (command, options) => {
      const [file, ...args] = parseCommand(command);
      return execa(file, args, options);
    };
    module.exports.commandSync = (command, options) => {
      const [file, ...args] = parseCommand(command);
      return execa.sync(file, args, options);
    };
    module.exports.node = (scriptPath, args, options = {}) => {
      if (args && !Array.isArray(args) && typeof args === "object") {
        options = args;
        args = [];
      }
      const stdio = normalizeStdio.node(options);
      const defaultExecArgv = process.execArgv.filter((arg) => !arg.startsWith("--inspect"));
      const {
        nodePath = process.execPath,
        nodeOptions = defaultExecArgv
      } = options;
      return execa(
        nodePath,
        [
          ...nodeOptions,
          scriptPath,
          ...Array.isArray(args) ? args : []
        ],
        {
          ...options,
          stdin: void 0,
          stdout: void 0,
          stderr: void 0,
          stdio,
          shell: false
        }
      );
    };
  }
});

// node_modules/@vercel/cli-exec/dist/envpath.js
var require_envpath = __commonJS({
  "node_modules/@vercel/cli-exec/dist/envpath.js"(exports, module) {
    "use strict";
    var __create2 = Object.create;
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __getProtoOf2 = Object.getPrototypeOf;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toESM2 = (mod, isNodeMode, target) => (target = mod != null ? __create2(__getProtoOf2(mod)) : {}, __copyProps2(
      // If the importer is in node compatibility mode or this is not an ESM
      // file that has been converted to a CommonJS file using a Babel-
      // compatible transform (i.e. "__esModule" has not been set), then set
      // "default" to the CommonJS "module.exports" for node compatibility.
      isNodeMode || !mod || !mod.__esModule ? __defProp2(target, "default", { value: mod, enumerable: true }) : target,
      mod
    ));
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var envpath_exports = {};
    __export(envpath_exports, {
      getEnvPath: () => getEnvPath,
      prependPathEntries: () => prependPathEntries,
      setEnvPath: () => setEnvPath,
      splitPath: () => splitPath
    });
    module.exports = __toCommonJS(envpath_exports);
    var import_node_path = __toESM2(__require("node:path"));
    function prependPathEntries(pathValue, directories) {
      const pathParts = pathValue.split(import_node_path.default.delimiter).filter(Boolean);
      const prepended = [];
      for (const directory of directories) {
        if (!pathParts.includes(directory) && !prepended.includes(directory)) {
          prepended.push(directory);
        }
      }
      if (prepended.length === 0) {
        return pathValue;
      }
      return pathValue === "" || pathValue === import_node_path.default.delimiter ? `${prepended.join(import_node_path.default.delimiter)}${pathValue}` : [...prepended, pathValue].join(import_node_path.default.delimiter);
    }
    function splitPath(pathValue) {
      return pathValue.split(import_node_path.default.delimiter).filter(Boolean);
    }
    function getEnvPath(env = process.env) {
      if (process.platform !== "win32") {
        return env.PATH ?? "";
      }
      const pathKeys = Object.keys(env).filter((key) => key.toLowerCase() === "path");
      for (let index = pathKeys.length - 1; index >= 0; index--) {
        const value = env[pathKeys[index]];
        if (value !== void 0) {
          return value;
        }
      }
      return "";
    }
    function setEnvPath(env = process.env, pathValue) {
      if (process.platform !== "win32") {
        return {
          ...env,
          PATH: pathValue
        };
      }
      const normalizedEnv = { ...env };
      for (const key of Object.keys(normalizedEnv)) {
        if (key !== "PATH" && key.toLowerCase() === "path") {
          delete normalizedEnv[key];
        }
      }
      normalizedEnv.PATH = pathValue;
      return normalizedEnv;
    }
  }
});

// node_modules/@vercel/cli-exec/dist/errutils.js
var require_errutils = __commonJS({
  "node_modules/@vercel/cli-exec/dist/errutils.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var errutils_exports = {};
    __export(errutils_exports, {
      getErrorMessage: () => getErrorMessage,
      isMissingPathError: () => isMissingPathError
    });
    module.exports = __toCommonJS(errutils_exports);
    function getErrorMessage(error) {
      if (error instanceof Error) {
        return error.message;
      }
      return String(error);
    }
    function isMissingPathError(error) {
      return typeof error === "object" && error !== null && "code" in error && (error.code === "ENOENT" || error.code === "ENOTDIR");
    }
  }
});

// node_modules/@vercel/cli-exec/dist/fsutils.js
var require_fsutils = __commonJS({
  "node_modules/@vercel/cli-exec/dist/fsutils.js"(exports, module) {
    "use strict";
    var __create2 = Object.create;
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __getProtoOf2 = Object.getPrototypeOf;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toESM2 = (mod, isNodeMode, target) => (target = mod != null ? __create2(__getProtoOf2(mod)) : {}, __copyProps2(
      // If the importer is in node compatibility mode or this is not an ESM
      // file that has been converted to a CommonJS file using a Babel-
      // compatible transform (i.e. "__esModule" has not been set), then set
      // "default" to the CommonJS "module.exports" for node compatibility.
      isNodeMode || !mod || !mod.__esModule ? __defProp2(target, "default", { value: mod, enumerable: true }) : target,
      mod
    ));
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var fsutils_exports = {};
    __export(fsutils_exports, {
      getCanonicalPath: () => getCanonicalPath,
      getCommandBase: () => getCommandBase,
      getDirectoriesBetween: () => getDirectoriesBetween,
      isNodeScript: () => isNodeScript,
      isSubpath: () => isSubpath,
      statIfExists: () => statIfExists
    });
    module.exports = __toCommonJS(fsutils_exports);
    var import_promises = __require("node:fs/promises");
    var import_node_path = __toESM2(__require("node:path"));
    var import_errutils = require_errutils();
    async function getCanonicalPath(filePath) {
      try {
        return await (0, import_promises.realpath)(filePath);
      } catch {
        return filePath;
      }
    }
    function getDirectoriesBetween(parent, child) {
      const directories = [];
      let current = import_node_path.default.resolve(child);
      const resolvedParent = import_node_path.default.resolve(parent);
      while (true) {
        directories.push(current);
        if (current === resolvedParent) {
          return directories.reverse();
        }
        const next2 = import_node_path.default.dirname(current);
        if (next2 === current) {
          return [];
        }
        current = next2;
      }
    }
    async function statIfExists(filePath) {
      try {
        return { stats: await (0, import_promises.stat)(filePath) };
      } catch (error) {
        if ((0, import_errutils.isMissingPathError)(error)) {
          return { missing: true };
        }
        return { reason: `could not inspect: ${(0, import_errutils.getErrorMessage)(error)}` };
      }
    }
    function isNodeScript(filePath) {
      return [".js", ".cjs", ".mjs"].includes(import_node_path.default.extname(filePath));
    }
    function isSubpath(parent, child) {
      const relativePath = import_node_path.default.relative(parent, child);
      return relativePath === "" || relativePath !== "" && !relativePath.startsWith("..") && !import_node_path.default.isAbsolute(relativePath);
    }
    function getCommandBase(command) {
      const extension = import_node_path.default.extname(command).toLowerCase();
      if (process.platform === "win32" && [".cmd", ".exe"].includes(extension)) {
        return import_node_path.default.basename(command, extension);
      }
      return import_node_path.default.basename(command);
    }
  }
});

// node_modules/@vercel/cli-exec/dist/safety.js
var require_safety = __commonJS({
  "node_modules/@vercel/cli-exec/dist/safety.js"(exports, module) {
    "use strict";
    var __create2 = Object.create;
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __getProtoOf2 = Object.getPrototypeOf;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toESM2 = (mod, isNodeMode, target) => (target = mod != null ? __create2(__getProtoOf2(mod)) : {}, __copyProps2(
      // If the importer is in node compatibility mode or this is not an ESM
      // file that has been converted to a CommonJS file using a Babel-
      // compatible transform (i.e. "__esModule" has not been set), then set
      // "default" to the CommonJS "module.exports" for node compatibility.
      isNodeMode || !mod || !mod.__esModule ? __defProp2(target, "default", { value: mod, enumerable: true }) : target,
      mod
    ));
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var safety_exports = {};
    __export(safety_exports, {
      getSkippedNodeModulesReason: () => getSkippedNodeModulesReason,
      getUnsafeDirectoryReason: () => getUnsafeDirectoryReason,
      getUnsafePackageBinReason: () => getUnsafePackageBinReason,
      getUnsafePackageDirectoryReason: () => getUnsafePackageDirectoryReason,
      getUnsafePackageFileReason: () => getUnsafePackageFileReason,
      getUnsafeStatsReason: () => getUnsafeStatsReason
    });
    module.exports = __toCommonJS(safety_exports);
    var import_promises = __require("node:fs/promises");
    var import_node_path = __toESM2(__require("node:path"));
    var import_errutils = require_errutils();
    var import_fsutils = require_fsutils();
    async function getSkippedNodeModulesReason(nodeModulesDirectory, parentDirectories) {
      const parentDirectory = import_node_path.default.dirname(nodeModulesDirectory);
      parentDirectories ??= [parentDirectory];
      for (const directory of parentDirectories) {
        let unsafeParentReason;
        try {
          unsafeParentReason = await getUnsafeDirectoryReason(directory);
        } catch (error) {
          unsafeParentReason = `could not inspect: ${(0, import_errutils.getErrorMessage)(error)}`;
        }
        if (unsafeParentReason) {
          return `${directory} is ${unsafeParentReason}`;
        }
      }
      const result = await (0, import_fsutils.statIfExists)(nodeModulesDirectory);
      if ("missing" in result) {
        return null;
      }
      if ("reason" in result) {
        return result.reason;
      }
      if (!result.stats.isDirectory()) {
        return "not a directory";
      }
      const unsafeNodeModulesReason = getUnsafeStatsReason(result.stats);
      if (unsafeNodeModulesReason) {
        return unsafeNodeModulesReason;
      }
      return await getSkippedLocalBinDirectoryReason(
        import_node_path.default.join(nodeModulesDirectory, ".bin")
      );
    }
    async function getSkippedLocalBinDirectoryReason(localBinDirectory) {
      const result = await (0, import_fsutils.statIfExists)(localBinDirectory);
      if ("missing" in result) {
        return null;
      }
      if ("reason" in result) {
        return `${localBinDirectory} ${result.reason}`;
      }
      if (!result.stats.isDirectory()) {
        return `${localBinDirectory} is not a directory`;
      }
      const unsafeLocalBinReason = getUnsafeStatsReason(result.stats);
      return unsafeLocalBinReason ? `${localBinDirectory} is ${unsafeLocalBinReason}` : null;
    }
    async function getUnsafePackageBinReason(nodeModulesDirectory, packageDirectory, binPath) {
      const unsafePackageDirectoryReason = await getUnsafePackageDirectoryReason(
        nodeModulesDirectory,
        packageDirectory
      );
      if (unsafePackageDirectoryReason) {
        return unsafePackageDirectoryReason;
      }
      return await getUnsafePackageFileReason(packageDirectory, binPath);
    }
    async function getUnsafePackageDirectoryReason(nodeModulesDirectory, packageDirectory) {
      const directoriesToCheck = (0, import_fsutils.getDirectoriesBetween)(
        nodeModulesDirectory,
        packageDirectory
      );
      if (directoriesToCheck.length === 0) {
        return `${packageDirectory} resolves outside local node_modules`;
      }
      for (const directory of directoriesToCheck) {
        const reason = await getUnsafeDirectoryReason(directory);
        if (reason) {
          return `${directory} is ${reason}`;
        }
      }
      return null;
    }
    async function getUnsafePackageFileReason(packageDirectory, filePath) {
      const directoriesToCheck = (0, import_fsutils.getDirectoriesBetween)(
        packageDirectory,
        import_node_path.default.dirname(filePath)
      );
      if (directoriesToCheck.length === 0) {
        return `${filePath} resolves outside package`;
      }
      for (const directory of directoriesToCheck) {
        const reason2 = await getUnsafeDirectoryReason(directory);
        if (reason2) {
          return `${directory} is ${reason2}`;
        }
      }
      const reason = await getUnsafeFileReason(filePath);
      return reason ? `${filePath} is ${reason}` : null;
    }
    async function getUnsafeDirectoryReason(directory) {
      const stats = await (0, import_promises.stat)(directory);
      if (!stats.isDirectory()) {
        return "not a directory";
      }
      return getUnsafeStatsReason(stats);
    }
    async function getUnsafeFileReason(filePath) {
      const stats = await (0, import_promises.stat)(filePath);
      if (!stats.isFile()) {
        return "not a file";
      }
      return getUnsafeStatsReason(stats);
    }
    function getUnsafeStatsReason(stats) {
      const getuid = process.geteuid ?? process.getuid;
      if (typeof getuid !== "function") {
        return null;
      }
      const uid = getuid();
      if ((stats.mode & 18) !== 0) {
        if ((stats.mode & 2) !== 0) {
          return "world-writable";
        }
        return "group-writable";
      }
      if (stats.uid !== uid) {
        return `owned by uid ${stats.uid}, current uid is ${uid}`;
      }
      return null;
    }
  }
});

// node_modules/@vercel/cli-exec/dist/lookup.js
var require_lookup = __commonJS({
  "node_modules/@vercel/cli-exec/dist/lookup.js"(exports, module) {
    "use strict";
    var __create2 = Object.create;
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __getProtoOf2 = Object.getPrototypeOf;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toESM2 = (mod, isNodeMode, target) => (target = mod != null ? __create2(__getProtoOf2(mod)) : {}, __copyProps2(
      // If the importer is in node compatibility mode or this is not an ESM
      // file that has been converted to a CommonJS file using a Babel-
      // compatible transform (i.e. "__esModule" has not been set), then set
      // "default" to the CommonJS "module.exports" for node compatibility.
      isNodeMode || !mod || !mod.__esModule ? __defProp2(target, "default", { value: mod, enumerable: true }) : target,
      mod
    ));
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var lookup_exports = {};
    __export(lookup_exports, {
      clearCachedCliInvocation: () => clearCachedCliInvocation,
      clearVercelCliLookupCache: () => clearVercelCliLookupCache2,
      findVercelCli: () => findVercelCli2,
      getLocalBinSearch: () => getLocalBinSearch,
      resolveCachedCliInvocation: () => resolveCachedCliInvocation,
      stripCheckoutPathEntries: () => stripCheckoutPathEntries,
      toVercelCliInvocation: () => toVercelCliInvocation
    });
    module.exports = __toCommonJS(lookup_exports);
    var import_promises = __require("node:fs/promises");
    var import_node_path = __toESM2(__require("node:path"));
    var import_envpath = require_envpath();
    var import_errutils = require_errutils();
    var import_fsutils = require_fsutils();
    var import_safety = require_safety();
    var cliInvocationCache = /* @__PURE__ */ new Map();
    async function findVercelCli2(options = {}) {
      const cwd = import_node_path.default.resolve(options.cwd ?? process.cwd());
      const pathValue = options.path ?? (0, import_envpath.getEnvPath)(process.env);
      const localBin = options.localBin !== false;
      const resolution = await resolveCachedCliInvocation(cwd, pathValue, localBin);
      return resolution.found ? toVercelCliInvocation(resolution) : null;
    }
    function resolveCachedCliInvocation(cwd, pathValue, localBin = true) {
      const cacheKey = getCliInvocationCacheKey(cwd, pathValue, localBin);
      if (cliInvocationCache.has(cacheKey)) {
        return cliInvocationCache.get(cacheKey);
      }
      const resolution = resolveCliInvocation(cwd, pathValue, localBin).catch(
        (error) => {
          cliInvocationCache.delete(cacheKey);
          throw error;
        }
      );
      cliInvocationCache.set(cacheKey, resolution);
      return resolution;
    }
    function toVercelCliInvocation(resolution) {
      return {
        command: resolution.command,
        commandArgs: resolution.commandArgs,
        source: resolution.source
      };
    }
    function clearVercelCliLookupCache2() {
      cliInvocationCache.clear();
    }
    function clearCachedCliInvocation(cwd, pathValue, localBin = true) {
      cliInvocationCache.delete(getCliInvocationCacheKey(cwd, pathValue, localBin));
    }
    async function resolveCliInvocation(cwd, pathValue, localBin) {
      const localBinSearch = await getLocalBinSearch(cwd);
      const trustedLocalBins = localBin ? localBinSearch : { directories: [], diagnostics: localBinSearch.diagnostics };
      const diagnostics = {
        localBinSearch: localBinSearch.diagnostics,
        skippedLocalBins: []
      };
      let resolvedPath = (0, import_envpath.prependPathEntries)(
        pathValue,
        trustedLocalBins.directories
      );
      if (!localBin) {
        const stripped = await stripCheckoutPathEntries(
          cwd,
          pathValue,
          localBinSearch.diagnostics
        );
        resolvedPath = stripped.pathValue;
        for (const skipped of stripped.skippedEntries) {
          recordSkippedLocalBin(diagnostics, skipped.directory, skipped.reason);
        }
      }
      for (const command of getVercelCommandNames()) {
        const resolvedCommand = await findCommandInPath(
          command,
          resolvedPath,
          cwd,
          trustedLocalBins,
          diagnostics
        );
        if (!resolvedCommand) {
          continue;
        }
        if ((0, import_fsutils.isNodeScript)(resolvedCommand.realPath)) {
          return {
            found: true,
            command: process.execPath,
            commandArgs: [resolvedCommand.realPath],
            source: resolvedCommand.source,
            diagnostics
          };
        }
        return {
          found: true,
          command: resolvedCommand.realPath,
          commandArgs: [],
          source: resolvedCommand.source,
          diagnostics
        };
      }
      return { found: false, diagnostics };
    }
    async function findCommandInPath(command, pathValue, cwd, localBinSearch, diagnostics) {
      for (const directory of (0, import_envpath.splitPath)(pathValue)) {
        const candidate = getPathCommandCandidate(directory, command, cwd);
        try {
          const canAccess = await canAccessCommandCandidate(
            candidate,
            localBinSearch,
            diagnostics
          );
          if (canAccess) {
            const resolvedCommand = await resolveCommandCandidate(
              command,
              candidate,
              localBinSearch,
              diagnostics
            );
            if (resolvedCommand) {
              return resolvedCommand;
            }
          }
        } catch {
        }
      }
      return null;
    }
    function getPathCommandCandidate(directory, command, cwd) {
      const candidateDirectory = import_node_path.default.isAbsolute(directory) ? directory : import_node_path.default.resolve(cwd, directory);
      return import_node_path.default.join(candidateDirectory, command);
    }
    async function canAccessCommandCandidate(candidate, localBinSearch, diagnostics) {
      try {
        await (0, import_promises.access)(
          candidate,
          process.platform === "win32" ? import_promises.constants.F_OK : import_promises.constants.F_OK | import_promises.constants.X_OK
        );
        return true;
      } catch (error) {
        if (!(0, import_errutils.isMissingPathError)(error)) {
          await recordInaccessibleLocalBinCandidate(
            candidate,
            error,
            localBinSearch,
            diagnostics
          );
        }
        return false;
      }
    }
    async function recordInaccessibleLocalBinCandidate(candidate, error, localBinSearch, diagnostics) {
      const localBinCandidate = await classifyPathLocalBinCandidate(
        candidate,
        localBinSearch.directories
      );
      if (!localBinCandidate) {
        return;
      }
      recordSkippedLocalBin(
        diagnostics,
        candidate,
        "reason" in localBinCandidate ? localBinCandidate.reason : `local bin is not accessible: ${(0, import_errutils.getErrorMessage)(error)}`
      );
    }
    async function resolveCommandCandidate(command, candidate, localBinSearch, diagnostics) {
      if (!(await (0, import_promises.stat)(candidate)).isFile()) {
        return null;
      }
      const realPath = await (0, import_promises.realpath)(candidate);
      const localBinCandidate = await classifyPathLocalBinCandidate(
        candidate,
        localBinSearch.directories
      );
      if (!localBinCandidate) {
        return { realPath, source: "path" };
      }
      if ("reason" in localBinCandidate) {
        recordSkippedLocalBin(diagnostics, candidate, localBinCandidate.reason);
        return null;
      }
      const localPackageBinResult = await getLocalVercelPackageBin(
        command,
        localBinCandidate.directory
      );
      if ("reason" in localPackageBinResult) {
        recordSkippedLocalBin(diagnostics, candidate, localPackageBinResult.reason);
        return null;
      }
      return { realPath: localPackageBinResult.binPath, source: "local-bin" };
    }
    function recordSkippedLocalBin(diagnostics, candidate, reason) {
      diagnostics.skippedLocalBins.push({ candidate, reason });
    }
    function getVercelCommandNames() {
      const commandBases = ["vercel"];
      if (process.platform !== "win32") {
        return commandBases;
      }
      const extensions = [".cmd", ".exe", ""];
      return commandBases.flatMap(
        (command) => extensions.map((extension) => `${command}${extension}`)
      );
    }
    async function getLocalBinSearch(cwd) {
      const searchRoot = await (0, import_fsutils.getCanonicalPath)(import_node_path.default.resolve(cwd));
      const ancestorSearch = await getAncestorDirectorySearch(searchRoot);
      const skippedNodeModules = [];
      const directories = [];
      for (const directory of ancestorSearch.directories) {
        const nodeModulesDirectory = import_node_path.default.join(directory, "node_modules");
        const parentDirectories = ancestorSearch.stopReason === "project-root-marker" ? (0, import_fsutils.getDirectoriesBetween)(ancestorSearch.stoppedAt, directory) : (0, import_fsutils.getDirectoriesBetween)(directory, searchRoot);
        const skippedReason = await (0, import_safety.getSkippedNodeModulesReason)(
          nodeModulesDirectory,
          parentDirectories
        );
        if (skippedReason) {
          skippedNodeModules.push({
            directory: nodeModulesDirectory,
            reason: skippedReason
          });
          continue;
        }
        directories.push(import_node_path.default.join(nodeModulesDirectory, ".bin"));
      }
      return {
        directories,
        diagnostics: {
          searchRoot,
          stoppedAt: ancestorSearch.stoppedAt,
          stopReason: ancestorSearch.stopReason,
          markerPath: ancestorSearch.markerPath,
          skippedNodeModules
        }
      };
    }
    async function stripCheckoutPathEntries(cwd, pathValue, diagnostics) {
      const checkoutRoot = diagnostics.stopReason === "project-root-marker" ? diagnostics.stoppedAt : diagnostics.searchRoot;
      const entries = [];
      const skippedEntries = [];
      for (const entry of (0, import_envpath.splitPath)(pathValue)) {
        const directory = import_node_path.default.resolve(cwd, entry);
        const canonicalDirectory = await (0, import_fsutils.getCanonicalPath)(directory);
        const reason = getSkippedPathEntryReason(
          entry,
          directory,
          canonicalDirectory,
          checkoutRoot
        );
        if (reason) {
          skippedEntries.push({ directory, reason });
        } else {
          entries.push(entry);
        }
      }
      return { pathValue: entries.join(import_node_path.default.delimiter), skippedEntries };
    }
    function getSkippedPathEntryReason(entry, directory, canonicalDirectory, checkoutRoot) {
      if ((0, import_fsutils.isSubpath)(checkoutRoot, canonicalDirectory)) {
        return "PATH entry is inside the project";
      }
      if (isNodeModulesBin(directory) || isNodeModulesBin(canonicalDirectory)) {
        return "PATH entry is a node_modules/.bin directory";
      }
      if (!import_node_path.default.isAbsolute(entry)) {
        return "PATH entry is relative";
      }
      return null;
    }
    function isNodeModulesBin(directory) {
      return import_node_path.default.basename(directory) === ".bin" && import_node_path.default.basename(import_node_path.default.dirname(directory)) === "node_modules";
    }
    async function getAncestorDirectorySearch(cwd) {
      const directories = [];
      let current = import_node_path.default.resolve(cwd);
      while (true) {
        directories.push(current);
        const marker = await getProjectRootMarker(current);
        if (marker) {
          return {
            directories,
            stoppedAt: current,
            stopReason: "project-root-marker",
            markerPath: marker.path
          };
        }
        const parent = import_node_path.default.dirname(current);
        if (parent === current) {
          return {
            directories,
            stoppedAt: current,
            stopReason: "filesystem-root"
          };
        }
        current = parent;
      }
    }
    async function getProjectRootMarker(directory) {
      const gitPath = import_node_path.default.join(directory, ".git");
      try {
        await (0, import_promises.stat)(gitPath);
        return { path: gitPath };
      } catch {
      }
      return null;
    }
    async function getLocalBinDirectory(filePath, localBinDirectories) {
      const resolvedFilePath = import_node_path.default.resolve(filePath);
      let canonicalFilePath = resolvedFilePath;
      try {
        canonicalFilePath = import_node_path.default.join(
          await (0, import_promises.realpath)(import_node_path.default.dirname(resolvedFilePath)),
          import_node_path.default.basename(resolvedFilePath)
        );
      } catch {
      }
      for (let localBinDirectory of localBinDirectories) {
        try {
          localBinDirectory = await (0, import_promises.realpath)(localBinDirectory);
        } catch {
        }
        if (canonicalFilePath.startsWith(`${localBinDirectory}${import_node_path.default.sep}`)) {
          return localBinDirectory;
        }
      }
      return null;
    }
    async function getNodeModulesBinDirectory(filePath) {
      const candidateDirectory = import_node_path.default.resolve(import_node_path.default.dirname(filePath));
      const directories = [candidateDirectory];
      try {
        const canonicalDirectory = await (0, import_promises.realpath)(candidateDirectory);
        if (!directories.includes(canonicalDirectory)) {
          directories.push(canonicalDirectory);
        }
      } catch {
      }
      for (const directory of directories) {
        if (import_node_path.default.basename(directory) === ".bin" && import_node_path.default.basename(import_node_path.default.dirname(directory)) === "node_modules") {
          return directory;
        }
      }
      return null;
    }
    async function classifyPathLocalBinCandidate(filePath, localBinDirectories) {
      const localBinDirectory = await getLocalBinDirectory(
        filePath,
        localBinDirectories
      );
      if (localBinDirectory) {
        return { directory: localBinDirectory };
      }
      const nodeModulesBinDirectory = await getNodeModulesBinDirectory(filePath);
      if (!nodeModulesBinDirectory) {
        return null;
      }
      const nodeModulesDirectory = import_node_path.default.dirname(nodeModulesBinDirectory);
      const skippedReason = await (0, import_safety.getSkippedNodeModulesReason)(nodeModulesDirectory);
      if (skippedReason) {
        return { reason: `local node_modules is ${skippedReason}` };
      }
      return { reason: "local bin is outside project lookup boundary" };
    }
    async function getLocalVercelPackageBin(command, localBinDirectory) {
      const commandBase = (0, import_fsutils.getCommandBase)(command);
      const nodeModulesDirectory = import_node_path.default.dirname(localBinDirectory);
      if (commandBase !== "vercel" || import_node_path.default.basename(nodeModulesDirectory) !== "node_modules") {
        return { reason: "not a local vercel bin" };
      }
      try {
        const localPackage = await getLocalVercelPackage(nodeModulesDirectory);
        if ("reason" in localPackage) {
          return localPackage;
        }
        const packageJsonResult = await readLocalVercelPackageJson(
          localPackage.realPackageDirectory
        );
        if ("reason" in packageJsonResult) {
          return packageJsonResult;
        }
        localPackage.packageJson = packageJsonResult.packageJson;
        return await getDeclaredLocalVercelPackageBin(localPackage, commandBase);
      } catch (error) {
        return {
          reason: `could not validate local vercel package: ${(0, import_errutils.getErrorMessage)(error)}`
        };
      }
    }
    async function getLocalVercelPackage(nodeModulesDirectory) {
      const packageDirectory = import_node_path.default.join(nodeModulesDirectory, "vercel");
      const realNodeModulesDirectory = await (0, import_promises.realpath)(nodeModulesDirectory);
      const realPackageDirectory = await (0, import_promises.realpath)(packageDirectory);
      if (!(0, import_fsutils.isSubpath)(realNodeModulesDirectory, realPackageDirectory)) {
        return {
          reason: "local vercel package resolves outside local node_modules"
        };
      }
      const unsafePackageDirectoryReason = await (0, import_safety.getUnsafePackageDirectoryReason)(
        realNodeModulesDirectory,
        realPackageDirectory
      );
      if (unsafePackageDirectoryReason) {
        return {
          reason: `local vercel package is unsafe: ${unsafePackageDirectoryReason}`
        };
      }
      return {
        realNodeModulesDirectory,
        realPackageDirectory,
        packageJson: {}
      };
    }
    async function readLocalVercelPackageJson(realPackageDirectory) {
      const packageJsonPath = import_node_path.default.join(realPackageDirectory, "package.json");
      const realPackageJsonPath = await (0, import_promises.realpath)(packageJsonPath);
      if (!(0, import_fsutils.isSubpath)(realPackageDirectory, realPackageJsonPath)) {
        return { reason: "local vercel package.json resolves outside package" };
      }
      const unsafePackageJsonReason = await (0, import_safety.getUnsafePackageFileReason)(
        realPackageDirectory,
        realPackageJsonPath
      );
      if (unsafePackageJsonReason) {
        return {
          reason: `local vercel package.json is unsafe: ${unsafePackageJsonReason}`
        };
      }
      const packageJson = JSON.parse(
        await (0, import_promises.readFile)(realPackageJsonPath, "utf8")
      );
      if (packageJson.name !== "vercel") {
        return {
          reason: 'local vercel package.json does not have name "vercel"'
        };
      }
      return { packageJson };
    }
    async function getDeclaredLocalVercelPackageBin(localPackage, commandBase) {
      const { packageJson, realNodeModulesDirectory, realPackageDirectory } = localPackage;
      const binTarget = getPackageBinTarget(packageJson, commandBase);
      if (!binTarget) {
        return { reason: "local vercel package does not declare bin.vercel" };
      }
      const declaredBinPath = import_node_path.default.resolve(realPackageDirectory, binTarget);
      const realDeclaredBinPath = await (0, import_promises.realpath)(declaredBinPath);
      if (!(0, import_fsutils.isSubpath)(realPackageDirectory, realDeclaredBinPath)) {
        return { reason: "local vercel package bin resolves outside package" };
      }
      const unsafePackageBinReason = await (0, import_safety.getUnsafePackageBinReason)(
        realNodeModulesDirectory,
        realPackageDirectory,
        realDeclaredBinPath
      );
      if (unsafePackageBinReason) {
        return {
          reason: `local vercel package bin is unsafe: ${unsafePackageBinReason}`
        };
      }
      if (process.platform !== "win32" && !(0, import_fsutils.isNodeScript)(realDeclaredBinPath)) {
        try {
          await (0, import_promises.access)(realDeclaredBinPath, import_promises.constants.F_OK | import_promises.constants.X_OK);
        } catch (error) {
          return {
            reason: `local vercel package bin is not executable: ${(0, import_errutils.getErrorMessage)(error)}`
          };
        }
      }
      return { binPath: realDeclaredBinPath };
    }
    function getPackageBinTarget(packageJson, command) {
      const bin = packageJson.bin;
      if (typeof bin === "string") {
        return command === "vercel" ? bin : null;
      }
      if (bin && typeof bin === "object") {
        const target = bin[command];
        if (typeof target === "string") {
          return target;
        }
      }
      return null;
    }
    function getCliInvocationCacheKey(cwd, pathValue, localBin) {
      return `${cwd}\0${pathValue}\0${localBin ? "local-bin" : "path-only"}`;
    }
  }
});

// node_modules/@vercel/cli-exec/dist/exec.js
var require_exec = __commonJS({
  "node_modules/@vercel/cli-exec/dist/exec.js"(exports, module) {
    "use strict";
    var __create2 = Object.create;
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __getProtoOf2 = Object.getPrototypeOf;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toESM2 = (mod, isNodeMode, target) => (target = mod != null ? __create2(__getProtoOf2(mod)) : {}, __copyProps2(
      // If the importer is in node compatibility mode or this is not an ESM
      // file that has been converted to a CommonJS file using a Babel-
      // compatible transform (i.e. "__esModule" has not been set), then set
      // "default" to the CommonJS "module.exports" for node compatibility.
      isNodeMode || !mod || !mod.__esModule ? __defProp2(target, "default", { value: mod, enumerable: true }) : target,
      mod
    ));
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var exec_exports = {};
    __export(exec_exports, {
      execVercelCli: () => execVercelCli2
    });
    module.exports = __toCommonJS(exec_exports);
    var import_node_path = __toESM2(__require("node:path"));
    var import_execa = __toESM2(require_execa());
    var import_envpath = require_envpath();
    var import_errors = require_errors();
    var import_lookup = require_lookup();
    async function execVercelCli2(args, options = {}) {
      const cwd = import_node_path.default.resolve(options.cwd ?? process.cwd());
      await (0, import_errors.assertValidCwd)(cwd);
      const env = mergeExecEnv(options.env);
      const pathValue = (0, import_envpath.getEnvPath)(env);
      const localBin = options.localBin !== false;
      try {
        return await execResolvedVercelCli(
          args,
          options,
          cwd,
          env,
          pathValue,
          localBin
        );
      } catch (error) {
        if (error instanceof import_errors.VercelCliError && error.code === "VERCEL_CLI_NOT_FOUND") {
          (0, import_lookup.clearCachedCliInvocation)(cwd, pathValue, localBin);
          return await execResolvedVercelCli(
            args,
            options,
            cwd,
            env,
            pathValue,
            localBin
          );
        }
        throw error;
      }
    }
    async function execResolvedVercelCli(args, options, cwd, env, pathValue, localBin) {
      const invocation = await resolveInvocationOrThrow(cwd, pathValue, localBin);
      try {
        const execaOptions = {
          input: options.input,
          stdio: options.stdio,
          stdin: options.stdin,
          stdout: options.stdout,
          stderr: options.stderr,
          timeout: options.timeout,
          cwd,
          env: await buildChildEnvPath(cwd, env, localBin),
          windowsHide: true
        };
        if (options.signal) {
          execaOptions.signal = options.signal;
        }
        const { stdout, stderr } = await (0, import_execa.default)(
          invocation.command,
          [...invocation.commandArgs, ...args],
          execaOptions
        );
        return { stdout, stderr, invocation };
      } catch (error) {
        throw (0, import_errors.toVercelCliError)(invocation, error);
      }
    }
    async function resolveInvocationOrThrow(cwd, pathValue, localBin) {
      const resolution = await (0, import_lookup.resolveCachedCliInvocation)(cwd, pathValue, localBin);
      if (!resolution.found) {
        throw new import_errors.VercelCliError({
          code: "VERCEL_CLI_NOT_FOUND",
          message: (0, import_errors.getCliNotFoundMessage)(resolution.diagnostics)
        });
      }
      return (0, import_lookup.toVercelCliInvocation)(resolution);
    }
    function mergeExecEnv(env) {
      if (!env) {
        return process.env;
      }
      return { ...process.env, ...env };
    }
    async function buildChildEnvPath(cwd, env = process.env, localBin = true) {
      const localPath = await buildChildPathValue(cwd, (0, import_envpath.getEnvPath)(env), localBin);
      return (0, import_envpath.setEnvPath)(
        env,
        (0, import_envpath.prependPathEntries)(localPath, [import_node_path.default.dirname(process.execPath)])
      );
    }
    async function buildChildPathValue(cwd, pathValue = "", localBin = true) {
      const localBinSearch = await (0, import_lookup.getLocalBinSearch)(cwd);
      if (localBin) {
        return (0, import_envpath.prependPathEntries)(pathValue, localBinSearch.directories);
      }
      const stripped = await (0, import_lookup.stripCheckoutPathEntries)(
        cwd,
        pathValue,
        localBinSearch.diagnostics
      );
      return stripped.pathValue;
    }
  }
});

// node_modules/@vercel/cli-exec/dist/index.js
var require_dist = __commonJS({
  "node_modules/@vercel/cli-exec/dist/index.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var src_exports = {};
    __export(src_exports, {
      VercelCliError: () => import_errors.VercelCliError,
      clearVercelCliLookupCache: () => import_lookup.clearVercelCliLookupCache,
      execVercelCli: () => import_exec.execVercelCli,
      findVercelCli: () => import_lookup.findVercelCli
    });
    module.exports = __toCommonJS(src_exports);
    var import_errors = require_errors();
    var import_exec = require_exec();
    var import_lookup = require_lookup();
  }
});

// node_modules/@vercel/cli-config/dist/index.js
var require_dist2 = __commonJS({
  "node_modules/@vercel/cli-config/dist/index.js"(exports, module) {
    "use strict";
    var __create2 = Object.create;
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __getProtoOf2 = Object.getPrototypeOf;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __commonJS2 = (cb, mod) => function() {
      return mod || (0, cb[__getOwnPropNames2(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
    };
    var __export = (target, all) => {
      for (var name in all) __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from == "object" || typeof from == "function") for (let key of __getOwnPropNames2(from)) !__hasOwnProp2.call(to, key) && key !== except && __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      return to;
    };
    var __toESM2 = (mod, isNodeMode, target) => (target = mod != null ? __create2(__getProtoOf2(mod)) : {}, __copyProps2(isNodeMode || !mod || !mod.__esModule ? __defProp2(target, "default", { value: mod, enumerable: true }) : target, mod));
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var require_lib = __commonJS2({ "../../node_modules/.pnpm/os-paths@4.4.0/node_modules/os-paths/src/lib/index.js"(exports2, module2) {
      "use strict";
      var os = __require("os"), paths = __require("path"), isWinOS = /^win/i.test(process.platform);
      function normalize_path(path3) {
        return paths.normalize(paths.join(path3, "."));
      }
      var base = () => {
        let { env } = process, object2 = {};
        return object2.home = () => normalize_path(os.homedir ? os.homedir() : env.HOME), object2.temp = () => normalize_path(os.tmpdir ? os.tmpdir() : env.TMPDIR || env.TEMP || env.TMP), object2;
      }, windows = () => {
        let { env } = process, object2 = {};
        return object2.home = () => normalize_path(os.homedir ? os.homedir() : env.USERPROFILE || paths.join(env.HOMEDRIVE, env.HOMEPATH) || env.HOME), object2.temp = () => normalize_path(os.tmpdir ? os.tmpdir() : env.TEMP || env.TMP || paths.join(env.LOCALAPPDATA || env.SystemRoot || env.windir, "Temp")), object2;
      }, _OSPaths = class __OSPaths {
        constructor() {
          let OSPaths = function() {
            return new __OSPaths();
          };
          this._fn = OSPaths;
          let extension = isWinOS ? windows() : base();
          return Object.keys(extension).forEach((key) => {
            this._fn[key] = extension[key];
          }), this._fn;
        }
      };
      module2.exports = new _OSPaths();
    } });
    var require_lib2 = __commonJS2({ "../../node_modules/.pnpm/xdg-portable@7.3.0/node_modules/xdg-portable/src/lib/index.js"(exports2, module2) {
      "use strict";
      var path3 = __require("path"), osPaths = require_lib(), linux = () => {
        let object2 = {};
        return object2.cache = () => process.env.XDG_CACHE_HOME || path3.join(osPaths.home() || osPaths.temp(), ".cache"), object2.config = () => process.env.XDG_CONFIG_HOME || path3.join(osPaths.home() || osPaths.temp(), ".config"), object2.data = () => process.env.XDG_DATA_HOME || path3.join(osPaths.home() || osPaths.temp(), ".local", "share"), object2.runtime = () => process.env.XDG_RUNTIME_DIR || void 0, object2.state = () => process.env.XDG_STATE_HOME || path3.join(osPaths.home() || osPaths.temp(), ".local", "state"), object2;
      }, macos = () => {
        let object2 = {};
        return object2.cache = () => process.env.XDG_CACHE_HOME || path3.join(path3.join(osPaths.home() || osPaths.temp(), "Library"), "Caches"), object2.config = () => process.env.XDG_CONFIG_HOME || path3.join(path3.join(osPaths.home() || osPaths.temp(), "Library"), "Preferences"), object2.data = () => process.env.XDG_DATA_HOME || path3.join(path3.join(osPaths.home() || osPaths.temp(), "Library"), "Application Support"), object2.runtime = () => process.env.XDG_RUNTIME_DIR || void 0, object2.state = () => process.env.XDG_STATE_HOME || path3.join(path3.join(osPaths.home() || osPaths.temp(), "Library"), "State"), object2;
      }, windows = () => {
        let object2 = {};
        return object2.cache = () => {
          let localAppData = process.env.LOCALAPPDATA || path3.join(osPaths.home() || osPaths.temp(), "AppData", "Local");
          return process.env.XDG_CACHE_HOME || path3.join(localAppData, "xdg.cache");
        }, object2.config = () => {
          let appData = process.env.APPDATA || path3.join(osPaths.home() || osPaths.temp(), "AppData", "Roaming");
          return process.env.XDG_CONFIG_HOME || path3.join(appData, "xdg.config");
        }, object2.data = () => {
          let appData = process.env.APPDATA || path3.join(osPaths.home() || osPaths.temp(), "AppData", "Roaming");
          return process.env.XDG_DATA_HOME || path3.join(appData, "xdg.data");
        }, object2.runtime = () => process.env.XDG_RUNTIME_DIR || void 0, object2.state = () => {
          let localAppData = process.env.LOCALAPPDATA || path3.join(osPaths.home() || osPaths.temp(), "AppData", "Local");
          return process.env.XDG_STATE_HOME || path3.join(localAppData, "xdg.state");
        }, object2;
      }, _XDGPortable = () => {
        let XDGPortable = function() {
          return _XDGPortable();
        }, extension = {};
        return /^darwin$/i.test(process.platform) ? extension = macos() : /^win/i.test(process.platform) ? extension = windows() : extension = linux(), extension.configDirs = () => {
          let dirs = [];
          return dirs.push(extension.config()), process.env.XDG_CONFIG_DIRS && dirs.push(...process.env.XDG_CONFIG_DIRS.split(path3.delimiter)), dirs;
        }, extension.dataDirs = () => {
          let dirs = [];
          return dirs.push(extension.data()), process.env.XDG_DATA_DIRS && dirs.push(...process.env.XDG_DATA_DIRS.split(path3.delimiter)), dirs;
        }, Object.keys(extension).forEach((key) => {
          XDGPortable[key] = extension[key];
        }), XDGPortable;
      };
      module2.exports = _XDGPortable();
    } });
    var require_xdg_app_paths = __commonJS2({ "../../node_modules/.pnpm/xdg-app-paths@5.1.0/node_modules/xdg-app-paths/index.js"(exports2, module2) {
      "use strict";
      var path3 = __require("path"), os = __require("os"), xdg = require_lib2(), isWinOS = /^win/i.test(process.platform);
      function _normalizeOptions(options, isolated) {
        if (options = options || {}, typeof options != "object" && (options = { isolated: options }), options.isolated = options.isolated === void 0 || options.isolated === null ? isolated : options.isolated, typeof options.isolated != "boolean") throw new TypeError(`Expected boolean for "isolated" argument, got ${typeof options.isolated}`);
        return options;
      }
      var base = (name, isolated) => {
        let object2 = {};
        return object2.cache = (options = { isolated: null }) => (options = _normalizeOptions(options, isolated), path3.join(xdg.cache(), options.isolated ? name : "")), object2.config = (options = { isolated: null }) => (options = _normalizeOptions(options, isolated), path3.join(xdg.config(), options.isolated ? name : "")), object2.data = (options = { isolated: null }) => (options = _normalizeOptions(options, isolated), path3.join(xdg.data(), options.isolated ? name : "")), object2.runtime = (options = { isolated: null }) => (options = _normalizeOptions(options, isolated), xdg.runtime() ? path3.join(xdg.runtime(), options.isolated ? name : "") : void 0), object2.state = (options = { isolated: null }) => (options = _normalizeOptions(options, isolated), path3.join(xdg.state(), options.isolated ? name : "")), object2.configDirs = (options = { isolated: null }) => (options = _normalizeOptions(options, isolated), xdg.configDirs().map((s) => path3.join(s, options.isolated ? name : ""))), object2.dataDirs = (options = { isolated: null }) => (options = _normalizeOptions(options, isolated), xdg.dataDirs().map((s) => path3.join(s, options.isolated ? name : ""))), object2;
      }, windows = (name, isolated) => {
        let { env } = process, homedir2 = os.homedir(), tmpdir = os.tmpdir(), appData = env.APPDATA || path3.join(homedir2 || tmpdir, "AppData", "Roaming"), localAppData = env.LOCALAPPDATA || path3.join(homedir2 || tmpdir, "AppData", "Local"), object2 = {};
        return object2.cache = (options = { isolated: null }) => (options = _normalizeOptions(options, isolated), !options.isolated || env.XDG_CACHE_HOME ? path3.join(xdg.cache(), options.isolated ? name : "") : path3.join(localAppData, options.isolated ? name : "", "Cache")), object2.config = (options = { isolated: null }) => (options = _normalizeOptions(options, isolated), !options.isolated || env.XDG_CONFIG_HOME ? path3.join(xdg.config(), options.isolated ? name : "") : path3.join(appData, options.isolated ? name : "", "Config")), object2.data = (options = { isolated: null }) => (options = _normalizeOptions(options, isolated), !options.isolated || env.XDG_DATA_HOME ? path3.join(xdg.data(), options.isolated ? name : "") : path3.join(appData, options.isolated ? name : "", "Data")), object2.runtime = (options = { isolated: null }) => (options = _normalizeOptions(options, isolated), xdg.runtime() ? path3.join(xdg.runtime(), options.isolated ? name : "") : void 0), object2.state = (options = { isolated: null }) => (options = _normalizeOptions(options, isolated), !options.isolated || env.XDG_STATE_HOME ? path3.join(xdg.state(), options.isolated ? name : "") : path3.join(localAppData, options.isolated ? name : "", "State")), object2.configDirs = (options = { isolated: null }) => {
          options = _normalizeOptions(options, isolated);
          let dirs = [object2.config(options)];
          return env.XDG_CONFIG_DIRS && dirs.push(...env.XDG_CONFIG_DIRS.split(path3.delimiter).map((s) => path3.join(s, options.isolated ? name : ""))), dirs;
        }, object2.dataDirs = (options = { isolated: null }) => {
          options = _normalizeOptions(options, isolated);
          let dirs = [object2.data(options)];
          return env.XDG_DATA_DIRS && dirs.push(...env.XDG_DATA_DIRS.split(path3.delimiter).map((s) => path3.join(s, options.isolated ? name : ""))), dirs;
        }, object2;
      }, _XDGAppPaths = class __XDGAppPaths {
        constructor(options = { name: null, suffix: null, isolated: true }) {
          let XDGAppPaths = function(options2 = { name: null, suffix: null, isolated: true }) {
            return new __XDGAppPaths(options2);
          };
          this._fn = XDGAppPaths, options = options || {}, typeof options != "object" && (options = { name: options });
          let name = options.name || "";
          if (typeof name != "string") throw new TypeError(`Expected string for "name" argument, got ${typeof name}`);
          let suffix = options.suffix || "";
          if (typeof suffix != "string") throw new TypeError(`Expected string for "suffix" argument, got ${typeof suffix}`);
          let isolated = options.isolated === void 0 || options.isolated === null ? true : options.isolated;
          if (typeof isolated != "boolean") throw new TypeError(`Expected boolean for "isolated" argument, got ${typeof isolated}`);
          name || (name = path3.parse(process.pkg ? process.execPath : __require.main ? __require.main.filename : process.argv[0]).name), suffix && (name += suffix), this._fn.$name = () => name, this._fn.$isolated = () => isolated;
          let extension = isWinOS ? windows(name, isolated) : base(name, isolated);
          return Object.keys(extension).forEach((key) => {
            this._fn[key] = extension[key];
          }), this._fn;
        }
      };
      module2.exports = new _XDGAppPaths();
    } });
    var src_exports = {};
    __export(src_exports, { CRED_STORAGE_CONFIG_VALUES: () => CRED_STORAGE_CONFIG_VALUES, CRED_STORAGE_VALUES: () => CRED_STORAGE_VALUES, DEFAULT_CRED_STORAGE: () => DEFAULT_CRED_STORAGE, authConfigHasUsableTokenData: () => authConfigHasUsableTokenData, authConfigSchema: () => authConfigSchema2, credStorageSchema: () => credStorageSchema2, defaultAuthConfig: () => defaultAuthConfig, defaultGlobalConfig: () => defaultGlobalConfig, deleteAuthConfig: () => deleteAuthConfig, deleteAuthConfigFile: () => deleteAuthConfigFile, getAuthConfigFilePath: () => getAuthConfigFilePath, getCachePath: () => getCachePath, getConfigFilePath: () => getConfigFilePath, getDataPath: () => getDataPath, getDefaultAuthConfig: () => getDefaultAuthConfig, getDpopAuthConfigFilePath: () => getDpopAuthConfigFilePath, getGlobalPathConfig: () => getGlobalPathConfig, getLikelyEffectiveCredStorage: () => getLikelyEffectiveCredStorage, globalConfigSchema: () => globalConfigSchema2, guidanceConfigSchema: () => guidanceConfigSchema2, parseAuthConfig: () => parseAuthConfig, parseAuthFileConfig: () => parseAuthFileConfig, parseGlobalConfig: () => parseGlobalConfig, readAuthConfig: () => readAuthConfig, readAuthConfigFile: () => readAuthConfigFile, readAuthFileConfig: () => readAuthFileConfig, readConfigFile: () => readConfigFile, readGlobalConfigFile: () => readGlobalConfigFile, telemetryConfigSchema: () => telemetryConfigSchema2, tryReadAuthConfig: () => tryReadAuthConfig, updatesConfigSchema: () => updatesConfigSchema2, writeAuthConfig: () => writeAuthConfig, writeAuthConfigFile: () => writeAuthConfigFile, writeConfigFile: () => writeConfigFile, writeGlobalConfigFile: () => writeGlobalConfigFile });
    module.exports = __toCommonJS(src_exports);
    var CRED_STORAGE_CONFIG_VALUES = ["auto", "file", "keyring"];
    var CRED_STORAGE_VALUES = CRED_STORAGE_CONFIG_VALUES.filter((storage) => storage !== "auto");
    var DEFAULT_CRED_STORAGE = "file";
    var util_exports = {};
    __export(util_exports, { BIGINT_FORMAT_RANGES: () => BIGINT_FORMAT_RANGES, CONSTANT_CATCH: () => CONSTANT_CATCH, Class: () => Class, NUMBER_FORMAT_RANGES: () => NUMBER_FORMAT_RANGES, aborted: () => aborted, allowsEval: () => allowsEval, assert: () => assert, assertEqual: () => assertEqual, assertIs: () => assertIs, assertNever: () => assertNever, assertNotEqual: () => assertNotEqual, assignProp: () => assignProp, attachSchema: () => attachSchema, base64ToUint8Array: () => base64ToUint8Array, base64urlToUint8Array: () => base64urlToUint8Array, cached: () => cached, captureStackTrace: () => captureStackTrace, cleanEnum: () => cleanEnum, cleanRegex: () => cleanRegex, clone: () => clone, cloneDef: () => cloneDef, codePointLength: () => codePointLength, constantCatch: () => constantCatch, createTransparentProxy: () => createTransparentProxy, defineLazy: () => defineLazy, defineLazyInternal: () => defineLazyInternal, derived: () => derived, esc: () => esc, escapeRegex: () => escapeRegex, explicitlyAborted: () => explicitlyAborted, extend: () => extend, finalizeIssue: () => finalizeIssue, floatSafeRemainder: () => floatSafeRemainder, getElementAtPath: () => getElementAtPath, getEnumValues: () => getEnumValues, getLengthableOrigin: () => getLengthableOrigin, getParsedType: () => getParsedType, getSizableOrigin: () => getSizableOrigin, hexToUint8Array: () => hexToUint8Array, hide: () => hide, installLazyProp: () => installLazyProp, isObject: () => isObject, isPlainObject: () => isPlainObject, issue: () => issue, joinValues: () => joinValues, jsonStringifyReplacer: () => jsonStringifyReplacer, members: () => members, merge: () => merge, mergeDefs: () => mergeDefs, normalizeParams: () => normalizeParams, nullish: () => nullish, numKeys: () => numKeys, objectClone: () => objectClone, omit: () => omit, optionalKeys: () => optionalKeys, own: () => own, parsedType: () => parsedType, partial: () => partial, pick: () => pick, prefixIssues: () => prefixIssues, primitiveTypes: () => primitiveTypes, promiseAllObject: () => promiseAllObject, propertyKeyTypes: () => propertyKeyTypes, randomString: () => randomString, rawShape: () => rawShape, required: () => required, safeExtend: () => safeExtend, shallowClone: () => shallowClone, sizeCaps: () => sizeCaps, slugify: () => slugify, stringifyPrimitive: () => stringifyPrimitive, toZod: () => toZod, uint8ArrayToBase64: () => uint8ArrayToBase64, uint8ArrayToBase64url: () => uint8ArrayToBase64url, uint8ArrayToHex: () => uint8ArrayToHex, unwrapMessage: () => unwrapMessage });
    function assertEqual(val) {
      return val;
    }
    function assertNotEqual(val) {
      return val;
    }
    function toZod() {
      return (schema) => schema;
    }
    function assertIs(_arg) {
    }
    function assertNever(_x) {
      throw new Error("Unexpected value in exhaustive check");
    }
    function assert(_) {
    }
    function getEnumValues(entries) {
      let numericValues = Object.values(entries).filter((v) => typeof v == "number");
      return Object.entries(entries).filter(([k, _]) => numericValues.indexOf(+k) === -1).map(([_, v]) => v);
    }
    function joinValues(array2, separator = "|") {
      return array2.map((val) => stringifyPrimitive(val)).join(separator);
    }
    function jsonStringifyReplacer(_, value) {
      return typeof value == "bigint" ? value.toString() : value;
    }
    var Cached = class {
      constructor(getter) {
        this._getter = getter, this._value = void 0;
      }
      get value() {
        let getter = this._getter;
        return getter !== void 0 && (this._value = getter(), this._getter = void 0), this._value;
      }
    };
    function cached(getter) {
      return new Cached(getter);
    }
    function nullish(input) {
      return input == null;
    }
    function cleanRegex(source) {
      let start = source.startsWith("^") ? 1 : 0, end = source.endsWith("$") ? source.length - 1 : source.length;
      return source.slice(start, end);
    }
    function floatSafeRemainder(val, step) {
      let ratio = val / step, roundedRatio = Math.round(ratio), tolerance = 4 * Number.EPSILON * Math.max(Math.abs(ratio), 1);
      return Math.abs(ratio - roundedRatio) < tolerance ? 0 : ratio - roundedRatio;
    }
    var EVALUATING = Symbol("evaluating");
    function defineLazy(object2, key, getter) {
      let value;
      Object.defineProperty(object2, key, { get() {
        if (value !== EVALUATING) return value === void 0 && (value = EVALUATING, value = getter()), value;
      }, set(v) {
        Object.defineProperty(object2, key, { value: v });
      }, configurable: true });
    }
    function objectClone(obj) {
      return Object.create(Object.getPrototypeOf(obj), Object.getOwnPropertyDescriptors(obj));
    }
    function assignProp(target, prop, value) {
      Object.defineProperty(target, prop, { value, writable: true, enumerable: true, configurable: true });
    }
    function rawShape(def) {
      let desc = Object.getOwnPropertyDescriptor(def, "shape");
      return desc?.get ? desc.get.raw : desc?.value;
    }
    function sourceShape(schema) {
      return rawShape(schema._zod.def) ?? schema._zod.def.shape;
    }
    function deferProp(target, key, getter) {
      Object.defineProperty(target, key, { get() {
        let value = getter();
        return assignProp(this, key, value), value;
      }, enumerable: true, configurable: true });
    }
    function putProp(target, key, value) {
      key in target ? assignProp(target, key, value) : target[key] = value;
    }
    function mirrorShape(target, source, keys, wrap) {
      let raw = sourceShape(source);
      for (let key of keys) {
        let desc = Object.getOwnPropertyDescriptor(raw, key);
        desc.enumerable && (desc.get ? deferProp(target, key, () => {
          let value = source._zod.def.shape[key];
          return wrap ? wrap(value, key) : value;
        }) : putProp(target, key, wrap ? wrap(desc.value, key) : desc.value));
      }
    }
    function mirrorProps(target, source) {
      for (let key of Reflect.ownKeys(source)) {
        let desc = Object.getOwnPropertyDescriptor(source, key);
        desc.enumerable && (desc.get ? deferProp(target, key, () => source[key]) : putProp(target, key, desc.value));
      }
    }
    function mergeDefs(...defs) {
      let mergedDescriptors = {};
      for (let def of defs) {
        let descriptors = Object.getOwnPropertyDescriptors(def);
        Object.assign(mergedDescriptors, descriptors);
      }
      return Object.defineProperties({}, mergedDescriptors);
    }
    function cloneDef(schema) {
      return mergeDefs(schema._zod.def);
    }
    function getElementAtPath(obj, path3) {
      return path3 ? path3.reduce((acc, key) => acc?.[key], obj) : obj;
    }
    function promiseAllObject(promisesObj) {
      let keys = Object.keys(promisesObj), promises = keys.map((key) => promisesObj[key]);
      return Promise.all(promises).then((results) => {
        let resolvedObj = {};
        for (let i = 0; i < keys.length; i++) resolvedObj[keys[i]] = results[i];
        return resolvedObj;
      });
    }
    function randomString(length = 10) {
      let chars = "abcdefghijklmnopqrstuvwxyz", str = "";
      for (let i = 0; i < length; i++) str += chars[Math.floor(Math.random() * chars.length)];
      return str;
    }
    function esc(str) {
      return JSON.stringify(str);
    }
    function slugify(input) {
      return input.toLowerCase().trim().replace(/[^\w\s-]/g, "").replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "");
    }
    var captureStackTrace = "captureStackTrace" in Error ? Error.captureStackTrace : (..._args) => {
    };
    function isObject(data) {
      return typeof data == "object" && data !== null && !Array.isArray(data);
    }
    var allowsEval = cached(() => {
      if (globalConfig.jitless || typeof navigator < "u" && navigator?.userAgent?.includes("Cloudflare")) return false;
      try {
        let F = Function;
        return new F(""), true;
      } catch {
        return false;
      }
    });
    function isPlainObject(o) {
      if (isObject(o) === false) return false;
      let ctor = o.constructor;
      if (ctor === void 0 || typeof ctor != "function") return true;
      let prot = ctor.prototype;
      return !(isObject(prot) === false || Object.prototype.hasOwnProperty.call(prot, "isPrototypeOf") === false);
    }
    function shallowClone(o) {
      return isPlainObject(o) ? { ...o } : Array.isArray(o) ? [...o] : o instanceof Map ? new Map(o) : o instanceof Set ? new Set(o) : o;
    }
    function numKeys(data) {
      let keyCount = 0;
      for (let key in data) Object.prototype.hasOwnProperty.call(data, key) && keyCount++;
      return keyCount;
    }
    var getParsedType = (data) => {
      let t = typeof data;
      switch (t) {
        case "undefined":
          return "undefined";
        case "string":
          return "string";
        case "number":
          return Number.isNaN(data) ? "nan" : "number";
        case "boolean":
          return "boolean";
        case "function":
          return "function";
        case "bigint":
          return "bigint";
        case "symbol":
          return "symbol";
        case "object":
          return Array.isArray(data) ? "array" : data === null ? "null" : data.then && typeof data.then == "function" && data.catch && typeof data.catch == "function" ? "promise" : typeof Map < "u" && data instanceof Map ? "map" : typeof Set < "u" && data instanceof Set ? "set" : typeof Date < "u" && data instanceof Date ? "date" : typeof File < "u" && data instanceof File ? "file" : "object";
        default:
          throw new Error(`Unknown data type: ${t}`);
      }
    };
    var propertyKeyTypes = /* @__PURE__ */ new Set(["string", "number", "symbol"]);
    var primitiveTypes = /* @__PURE__ */ new Set(["string", "number", "bigint", "boolean", "symbol", "undefined"]);
    function escapeRegex(str) {
      return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
    function clone(inst, def, params) {
      let cl = new inst._zod.constr(def ?? inst._zod.def);
      return (!def || params?.parent) && (cl._zod.parent = inst), cl;
    }
    function normalizeParams(_params) {
      let params = _params;
      if (!params) return {};
      if (typeof params == "string") return { error: () => params };
      if (params?.message !== void 0) {
        if (params?.error !== void 0) throw new Error("Cannot specify both `message` and `error` params");
        params.error = params.message;
      }
      return delete params.message, typeof params.error == "string" ? { ...params, error: () => params.error } : params;
    }
    function createTransparentProxy(getter) {
      let target;
      return new Proxy({}, { get(_, prop, receiver) {
        return target ?? (target = getter()), Reflect.get(target, prop, receiver);
      }, set(_, prop, value, receiver) {
        return target ?? (target = getter()), Reflect.set(target, prop, value, receiver);
      }, has(_, prop) {
        return target ?? (target = getter()), Reflect.has(target, prop);
      }, deleteProperty(_, prop) {
        return target ?? (target = getter()), Reflect.deleteProperty(target, prop);
      }, ownKeys(_) {
        return target ?? (target = getter()), Reflect.ownKeys(target);
      }, getOwnPropertyDescriptor(_, prop) {
        return target ?? (target = getter()), Reflect.getOwnPropertyDescriptor(target, prop);
      }, defineProperty(_, prop, descriptor) {
        return target ?? (target = getter()), Reflect.defineProperty(target, prop, descriptor);
      } });
    }
    function stringifyPrimitive(value) {
      return typeof value == "bigint" ? value.toString() + "n" : typeof value == "string" ? `"${value}"` : `${value}`;
    }
    function optionalKeys(shape) {
      return Object.keys(shape).filter((k) => shape[k]._zod.optin !== void 0 && shape[k]._zod.optout === "optional");
    }
    var NUMBER_FORMAT_RANGES = (() => ({ safeint: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER], int32: [-2147483648, 2147483647], uint32: [0, 4294967295], float32: [-34028234663852886e22, 34028234663852886e22], float64: [-Number.MAX_VALUE, Number.MAX_VALUE] }))();
    var BIGINT_FORMAT_RANGES = { int64: [BigInt("-9223372036854775808"), BigInt("9223372036854775807")], uint64: [BigInt(0), BigInt("18446744073709551615")] };
    function pick(schema, mask) {
      let currDef = schema._zod.def, checks = currDef.checks;
      if (checks && checks.length > 0) throw new Error(".pick() cannot be used on object schemas containing refinements");
      let newShape = {};
      return mirrorShape(newShape, schema, maskedKeys(schema, mask)), clone(schema, mergeDefs(currDef, { shape: newShape, checks: [] }));
    }
    function maskedKeys(schema, mask) {
      let raw = sourceShape(schema), keys = [];
      for (let key of Reflect.ownKeys(mask)) {
        if (!Object.getOwnPropertyDescriptor(raw, key)?.enumerable) throw new Error(`Unrecognized key: "${String(key)}"`);
        mask[key] && keys.push(key);
      }
      return keys;
    }
    function omit(schema, mask) {
      let currDef = schema._zod.def, checks = currDef.checks;
      if (checks && checks.length > 0) throw new Error(".omit() cannot be used on object schemas containing refinements");
      let omitted = new Set(maskedKeys(schema, mask)), newShape = {};
      return mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)).filter((key) => !omitted.has(key))), clone(schema, mergeDefs(currDef, { shape: newShape, checks: [] }));
    }
    function extend(schema, shape) {
      if (!isPlainObject(shape)) throw new Error("Invalid input to extend: expected a plain object");
      let checks = schema._zod.def.checks;
      if (checks && checks.length > 0) {
        let existingShape = sourceShape(schema);
        for (let key of Reflect.ownKeys(shape)) if (Object.getOwnPropertyDescriptor(existingShape, key) !== void 0) throw new Error("Cannot overwrite keys on object schemas containing refinements. Use `.safeExtend()` instead.");
      }
      return clone(schema, mergeDefs(schema._zod.def, { shape: extended(schema, shape) }));
    }
    function extended(schema, shape) {
      let newShape = {};
      return mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema))), mirrorProps(newShape, shape), newShape;
    }
    function safeExtend(schema, shape) {
      if (!isPlainObject(shape)) throw new Error("Invalid input to safeExtend: expected a plain object");
      return clone(schema, mergeDefs(schema._zod.def, { shape: extended(schema, shape) }));
    }
    function merge(a, b) {
      if (!b?._zod?.def) throw new Error("Invalid input to merge: expected an object schema. To merge a plain shape, use `.extend()`.");
      if (a._zod.def.checks?.length) throw new Error(".merge() cannot be used on object schemas containing refinements. Use .safeExtend() instead.");
      let newShape = {};
      mirrorShape(newShape, a, Reflect.ownKeys(sourceShape(a))), mirrorShape(newShape, b, Reflect.ownKeys(sourceShape(b)));
      let def = mergeDefs(a._zod.def, { shape: newShape, get catchall() {
        return b._zod.def.catchall;
      }, checks: b._zod.def.checks ?? [] });
      return clone(a, def);
    }
    function partial(Class2, schema, mask, name = "partial") {
      let checks = schema._zod.def.checks;
      if (checks && checks.length > 0) throw new Error(`.${name}() cannot be used on object schemas containing refinements`);
      let selected = mask ? new Set(maskedKeys(schema, mask)) : void 0, newShape = {};
      return mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)), Class2 && ((value, key) => selected && !selected.has(key) ? value : new Class2({ type: "optional", innerType: value }))), clone(schema, mergeDefs(schema._zod.def, { shape: newShape, checks: [] }));
    }
    function required(Class2, schema, mask) {
      let selected = mask ? new Set(maskedKeys(schema, mask)) : void 0, newShape = {};
      return mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)), (value, key) => selected && !selected.has(key) ? value : new Class2({ type: "nonoptional", innerType: value })), clone(schema, mergeDefs(schema._zod.def, { shape: newShape }));
    }
    function aborted(x, startIndex = 0) {
      if (x.aborted === true) return true;
      for (let i = startIndex; i < x.issues.length; i++) if (x.issues[i]?.continue !== true) return true;
      return false;
    }
    function explicitlyAborted(x, startIndex = 0) {
      if (x.aborted === true) return true;
      for (let i = startIndex; i < x.issues.length; i++) if (x.issues[i]?.continue === false) return true;
      return false;
    }
    function prefixIssues(path3, issues) {
      return issues.map((iss) => {
        var _a3;
        return (_a3 = iss).path ?? (_a3.path = []), iss.path.unshift(path3), iss;
      });
    }
    function unwrapMessage(message) {
      return typeof message == "string" ? message : message?.message;
    }
    function sizeCaps(defChecks) {
      let caps = [];
      for (let ch of defChecks ?? []) {
        let d = ch._zod.def;
        if (!/_(length|size)$|_equals$/.test(d.check)) break;
        let max = d.maximum ?? d.length ?? d.size;
        max >= 0 && caps.push([max, ch]);
      }
      return caps;
    }
    function attachSchema(issues, start, inst) {
      var _a3;
      for (let i = start; i < issues.length; i++) (_a3 = issues[i]).schema ?? (_a3.schema = inst);
    }
    function finalizeIssue(iss, ctx, config2) {
      var _a3;
      let traits = iss.inst?._zod?.traits;
      traits?.has("$ZodType") && (traits.has("$ZodCheck") ? (_a3 = iss).schema ?? (_a3.schema = iss.inst) : iss.schema = iss.inst);
      let schemaError = iss.schema !== iss.inst ? iss.schema?._zod.def?.error : void 0, message = iss.message ? iss.message : unwrapMessage(iss.inst?._zod.def?.error?.(iss)) ?? unwrapMessage(schemaError?.(iss)) ?? unwrapMessage(ctx?.error?.(iss)) ?? unwrapMessage(config2.customError?.(iss)) ?? unwrapMessage(config2.localeError?.(iss)) ?? "Invalid input", full = {};
      for (let k of Object.keys(iss)) k === "inst" || k === "schema" || k === "continue" || k === "input" || k === "__proto__" || (full[k] = iss[k]);
      return full.path ?? (full.path = []), full.message = message, ctx?.reportInput && (full.input = iss.input), full;
    }
    function getSizableOrigin(input) {
      return input instanceof Set ? "set" : input instanceof Map ? "map" : input instanceof File ? "file" : "unknown";
    }
    var highSurrogate = /[\uD800-\uDBFF]/;
    function codePointLength(str) {
      let units = str.length;
      if (!highSurrogate.test(str)) return units;
      let count = units;
      for (let i = 0; i < units - 1; i++) (str.charCodeAt(i) & 64512) === 55296 && (str.charCodeAt(i + 1) & 64512) === 56320 && (count--, i++);
      return count;
    }
    function getLengthableOrigin(input) {
      return Array.isArray(input) ? "array" : typeof input == "string" ? "string" : "unknown";
    }
    function parsedType(data) {
      let t = typeof data;
      switch (t) {
        case "number":
          return Number.isNaN(data) ? "nan" : "number";
        case "object": {
          if (data === null) return "null";
          if (Array.isArray(data)) return "array";
          let obj = data;
          if (obj && Object.getPrototypeOf(obj) !== Object.prototype && "constructor" in obj && obj.constructor) return obj.constructor.name;
        }
      }
      return t;
    }
    function issue(...args) {
      let [iss, input, inst] = args;
      return typeof iss == "string" ? { message: iss, code: "custom", input, inst } : { ...iss };
    }
    function cleanEnum(obj) {
      return Object.entries(obj).filter(([k, _]) => Number.isNaN(Number.parseInt(k, 10))).map((el) => el[1]);
    }
    function base64ToUint8Array(base642) {
      let binaryString = atob(base642), bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i);
      return bytes;
    }
    function uint8ArrayToBase64(bytes) {
      let binaryString = "";
      for (let i = 0; i < bytes.length; i++) binaryString += String.fromCharCode(bytes[i]);
      return btoa(binaryString);
    }
    function base64urlToUint8Array(base64url2) {
      let base642 = base64url2.replace(/-/g, "+").replace(/_/g, "/"), padding = "=".repeat((4 - base642.length % 4) % 4);
      return base64ToUint8Array(base642 + padding);
    }
    function uint8ArrayToBase64url(bytes) {
      return uint8ArrayToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
    }
    function hexToUint8Array(hex) {
      let cleanHex = hex.replace(/^0x/, "");
      if (cleanHex.length % 2 !== 0) throw new Error("Invalid hex string length");
      let bytes = new Uint8Array(cleanHex.length / 2);
      for (let i = 0; i < cleanHex.length; i += 2) bytes[i / 2] = Number.parseInt(cleanHex.slice(i, i + 2), 16);
      return bytes;
    }
    function uint8ArrayToHex(bytes) {
      return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
    }
    var Class = class {
      constructor(..._args) {
      }
    };
    function members(proto, table) {
      for (let key in table) {
        let desc = Object.getOwnPropertyDescriptor(table, key);
        desc.get ? Object.defineProperty(proto, key, { ...desc, enumerable: false }) : defineBound(proto, key, desc.value);
      }
    }
    function own(inst, key, value, enumerable = true) {
      return Object.defineProperty(inst, key, { configurable: true, writable: true, enumerable, value }), value;
    }
    function hide(inst, key, value) {
      return own(inst, key, value, false);
    }
    function derived(computes, table) {
      for (let key in computes) {
        let compute = computes[key];
        Object.defineProperty(table, key, { configurable: true, enumerable: true, get() {
          return own(this, key, compute(this));
        }, set(value) {
          own(this, key, value);
        } });
      }
      return table;
    }
    function defineBound(proto, key, fn) {
      Object.defineProperty(proto, key, { configurable: true, get() {
        return this == null ? fn : own(this, key, fn.bind(this));
      }, set(value) {
        own(this, key, value);
      } });
    }
    function claim(inst, sentinel) {
      let proto = Object.getPrototypeOf(inst);
      return sentinel in proto ? void 0 : proto;
    }
    var installing;
    var broke = false;
    var breaker = { configurable: true, get() {
      broke = true;
    } };
    function defineLazyInternal(inst, key, compute) {
      let proto = Object.getPrototypeOf(inst._zod);
      if (key in proto && installing !== inst._zod) {
        installing = void 0;
        return;
      }
      installing = inst._zod, Object.defineProperty(proto, key, { configurable: true, get() {
        Object.defineProperty(this, key, breaker);
        let outer = broke;
        broke = false;
        try {
          let value = compute(this);
          return broke ? delete this[key] : Object.defineProperty(this, key, { configurable: true, writable: true, value }), broke = broke || outer, value;
        } catch (err) {
          throw delete this[key], broke = broke || outer, err;
        }
      }, set(value) {
        Object.defineProperty(this, key, { configurable: true, writable: true, value });
      } });
    }
    function installLazyProp(inst, key, make, enumerable) {
      let proto = claim(inst, key);
      proto && Object.defineProperty(proto, key, { configurable: true, get() {
        let desc = { configurable: true, writable: true, enumerable, value: void 0 };
        return Object.defineProperty(this, key, desc), desc.value = make(this), Object.defineProperty(this, key, desc), desc.value;
      }, set(value) {
        Object.defineProperty(this, key, { configurable: true, writable: true, enumerable, value });
      } });
    }
    var CONSTANT_CATCH = "~constantCatch";
    function constantCatch(value) {
      let fn = () => value;
      return fn[CONSTANT_CATCH] = true, fn;
    }
    var _a;
    var _zodDesc = { value: void 0, enumerable: false };
    var _E = "captureStackTrace" in Error ? Error : null;
    function newError(Definition) {
      let E = _E;
      if (E) {
        let saved = E.stackTraceLimit;
        if (typeof saved == "number") {
          try {
            E.stackTraceLimit = 0;
          } catch {
            return _E = null, new Definition();
          }
          try {
            return new Definition();
          } finally {
            E.stackTraceLimit = saved;
          }
        }
      }
      return new Definition();
    }
    function $constructor(name, initializer3, proto, params) {
      let zodProto = {};
      function Internals(def) {
        this.def = def, this.constr = _, this.traits = /* @__PURE__ */ new Set();
      }
      Internals.prototype = zodProto;
      let protoMembers = proto, initialized = protoMembers && /* @__PURE__ */ new WeakSet();
      function init(inst, def) {
        if (inst._zod) {
          if (inst._zod.traits.has(name)) return;
        } else {
          _zodDesc.value = new Internals(def);
          try {
            Object.defineProperty(inst, "_zod", _zodDesc);
          } finally {
            _zodDesc.value = void 0;
          }
        }
        if (inst._zod.traits.add(name), initializer3(inst, def), initialized) {
          let own2 = Object.getPrototypeOf(inst), ctorProto = inst._zod.constr.prototype, up = own2;
          for (; up && up !== ctorProto; ) up = Object.getPrototypeOf(up);
          let target = up ?? own2;
          initialized.has(target) || (initialized.add(target), members(target, protoMembers));
        }
        let proto2 = _.prototype;
        for (let k in proto2) Object.prototype.hasOwnProperty.call(proto2, k) && (k in inst || (inst[k] = proto2[k].bind(inst)));
      }
      let Parent = params?.Parent ?? Object;
      class Definition extends Parent {
      }
      Object.defineProperty(Definition, "name", { value: name });
      function _(def) {
        let inst = params?.Parent ? newError(Definition) : this;
        init(inst, def);
        let deferred = inst._zod.deferred;
        if (deferred) {
          for (let fn of deferred) fn();
          inst._zod.deferred = void 0;
        }
        let pp = globalThis.__zod_globalConfig?.postProcessor;
        return pp && pp(inst), inst;
      }
      return Object.defineProperty(_, "init", { value: init }), Object.defineProperty(_, Symbol.hasInstance, { value: (inst) => params?.Parent && inst instanceof params.Parent ? true : inst?._zod?.traits?.has(name) }), Object.defineProperty(_, "name", { value: name }), _;
    }
    var $ZodAsyncError = class extends Error {
      constructor() {
        super("Encountered Promise during synchronous parse. Use .parseAsync() instead.");
      }
    };
    var $ZodEncodeError = class extends Error {
      constructor(name) {
        super(`Encountered unidirectional transform during encode: ${name}`), this.name = "ZodEncodeError";
      }
    };
    (_a = globalThis).__zod_globalConfig ?? (_a.__zod_globalConfig = {});
    var globalConfig = globalThis.__zod_globalConfig;
    function config(newConfig) {
      return newConfig && Object.assign(globalConfig, newConfig), globalConfig;
    }
    function _getMessage() {
      let internals = this._zod;
      return internals.message ?? (internals.message = JSON.stringify(internals.def, jsonStringifyReplacer, 2)), internals.message;
    }
    function _setMessage(value) {
      this._zod.message = value;
    }
    var _messageDesc = { get: _getMessage, set: _setMessage, enumerable: true, configurable: true };
    var _issuesDesc = { value: void 0, enumerable: false };
    var _installedToString = new WeakSet([Object.prototype, Error.prototype]);
    var initializer = (inst, def) => {
      inst.name = "$ZodError", _issuesDesc.value = def, Object.defineProperty(inst, "issues", _issuesDesc), _issuesDesc.value = void 0, Object.defineProperty(inst, "message", _messageDesc);
      let proto = Object.getPrototypeOf(inst);
      _installedToString.has(proto) || (_installedToString.add(proto), Object.defineProperty(proto, "toString", { configurable: true, enumerable: false, get() {
        let value = () => this.message;
        return Object.defineProperty(this, "toString", { value, configurable: true, writable: true }), value;
      }, set(value) {
        Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
      } }));
    };
    var $ZodError = $constructor("$ZodError", initializer);
    var $ZodRealError = $constructor("$ZodError", initializer, void 0, { Parent: Error });
    function node(obj, key, make) {
      return Object.prototype.hasOwnProperty.call(obj, key) || (key === "__proto__" ? Object.defineProperty(obj, key, { value: make(), writable: true, enumerable: true, configurable: true }) : obj[key] = make()), obj[key];
    }
    function flattenError(error2, mapper = (issue2) => issue2.message) {
      let fieldErrors = {}, formErrors = [];
      for (let sub of error2.issues) sub.path.length > 0 ? node(fieldErrors, sub.path[0], () => []).push(mapper(sub)) : formErrors.push(mapper(sub));
      return { formErrors, fieldErrors };
    }
    function formatError(error2, mapper = (issue2) => issue2.message) {
      let fieldErrors = { _errors: [] }, processError = (error3, path3 = []) => {
        for (let issue2 of error3.issues) if (issue2.code === "invalid_union" && issue2.errors.length) issue2.errors.map((issues) => processError({ issues }, [...path3, ...issue2.path]));
        else if (issue2.code === "invalid_key") processError({ issues: issue2.issues }, [...path3, ...issue2.path]);
        else if (issue2.code === "invalid_element") processError({ issues: issue2.issues }, [...path3, ...issue2.path]);
        else {
          let fullpath = [...path3, ...issue2.path];
          if (fullpath.length === 0) fieldErrors._errors.push(mapper(issue2));
          else {
            let curr = fieldErrors, i = 0;
            for (; i < fullpath.length; ) {
              let el = fullpath[i], terminal = i === fullpath.length - 1;
              if (el === "_errors") {
                terminal && curr._errors.push(mapper(issue2)), i++;
                continue;
              }
              Object.prototype.hasOwnProperty.call(curr, el) || Object.defineProperty(curr, el, { value: { _errors: [] }, enumerable: true, writable: true, configurable: true });
              let node2 = curr[el];
              terminal && node2._errors.push(mapper(issue2)), curr = node2, i++;
            }
          }
        }
      };
      return processError(error2), fieldErrors;
    }
    function finalizeParams(callee, params) {
      return { callee: params?.callee ?? callee, Err: params?.Err };
    }
    var _parse = (_Err) => {
      let fn = (schema, value, _ctx, _params) => {
        let ctx = _ctx ? { ..._ctx, async: false } : { async: false }, result = schema._zod.run({ value, issues: [] }, ctx);
        if (result instanceof Promise) throw new $ZodAsyncError();
        if (result.issues.length) {
          let e = new (_params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
          throw captureStackTrace(e, _params?.callee ?? fn), e;
        }
        return result.value;
      };
      return fn;
    };
    var _parseAsync = (_Err) => {
      let fn = async (schema, value, _ctx, params) => {
        let ctx = _ctx ? { ..._ctx, async: true } : { async: true }, result = schema._zod.run({ value, issues: [] }, ctx);
        if (result instanceof Promise && (result = await result), result.issues.length) {
          let e = new (params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
          throw captureStackTrace(e, params?.callee ?? fn), e;
        }
        return result.value;
      };
      return fn;
    };
    var _safeParse = (_Err) => (schema, value, _ctx) => {
      let ctx = _ctx ? { ..._ctx, async: false } : { async: false }, result = schema._zod.run({ value, issues: [] }, ctx);
      if (result instanceof Promise) throw new $ZodAsyncError();
      return result.issues.length ? failure(_Err, result.issues, ctx) : { success: true, data: result.value };
    };
    function failure(Err, issues, ctx) {
      let error2;
      return { success: false, get error() {
        return error2 || (error2 = new Err(issues.map((iss) => finalizeIssue(iss, ctx, config()))), issues = void 0, ctx = void 0), error2;
      }, set error(e) {
        error2 = e, issues = void 0, ctx = void 0;
      } };
    }
    var _safeParseAsync = (_Err) => async (schema, value, _ctx) => {
      let ctx = _ctx ? { ..._ctx, async: true } : { async: true }, result = schema._zod.run({ value, issues: [] }, ctx);
      return result instanceof Promise && (result = await result), result.issues.length ? failure(_Err, result.issues, ctx) : { success: true, data: result.value };
    };
    var COMPILE_INVALID = Symbol.for("zod.compile.invalid");
    var COMPILE_FALLBACK = Symbol.for("zod.compile.fallback");
    var validate = (schema, value, _ctx) => {
      let validator = schema._zod.bag.validator;
      if (validator !== void 0) {
        if (validator(value) !== COMPILE_INVALID) return true;
        if (validator.definite === true && _ctx === void 0) return false;
      }
      return validateFallback(schema, value, _ctx);
    };
    function validateFallback(schema, value, _ctx) {
      let ctx = _ctx ? { ..._ctx, async: false, abortEarly: true } : { async: false, abortEarly: true }, fallbackRun = schema._zod.bag.fallbackRun, result;
      if (fallbackRun ? (ctx[COMPILE_FALLBACK] = true, result = fallbackRun({ value, issues: [] }, ctx)) : result = schema._zod.run({ value, issues: [] }, ctx), result instanceof Promise) throw new $ZodAsyncError();
      return result.issues.length === 0;
    }
    var validateAsync = async (schema, value, _ctx) => {
      let ctx = _ctx ? { ..._ctx, async: true, abortEarly: true } : { async: true, abortEarly: true }, result = schema._zod.run({ value, issues: [] }, ctx);
      return result instanceof Promise && (result = await result), result.issues.length === 0;
    };
    var _encode = (_Err) => {
      let parse2 = _parse(_Err), fn = (schema, value, _ctx, _params) => {
        let ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
        return parse2(schema, value, ctx, finalizeParams(fn, _params));
      };
      return fn;
    };
    var _decode = (_Err) => {
      let parse2 = _parse(_Err), fn = (schema, value, _ctx, _params) => parse2(schema, value, _ctx, finalizeParams(fn, _params));
      return fn;
    };
    var _encodeAsync = (_Err) => {
      let parseAsync2 = _parseAsync(_Err), fn = async (schema, value, _ctx, _params) => {
        let ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
        return await parseAsync2(schema, value, ctx, finalizeParams(fn, _params));
      };
      return fn;
    };
    var _decodeAsync = (_Err) => {
      let parseAsync2 = _parseAsync(_Err), fn = async (schema, value, _ctx, _params) => await parseAsync2(schema, value, _ctx, finalizeParams(fn, _params));
      return fn;
    };
    var _safeEncode = (_Err) => (schema, value, _ctx) => {
      let ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
      return _safeParse(_Err)(schema, value, ctx);
    };
    var _safeDecode = (_Err) => (schema, value, _ctx) => _safeParse(_Err)(schema, value, _ctx);
    var _safeEncodeAsync = (_Err) => async (schema, value, _ctx) => {
      let ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
      return _safeParseAsync(_Err)(schema, value, ctx);
    };
    var _safeDecodeAsync = (_Err) => async (schema, value, _ctx) => _safeParseAsync(_Err)(schema, value, _ctx);
    var cuid = /^[cC][0-9a-z]{6,}$/;
    var cuid2 = /^[0-9a-z]+$/;
    var ulid = /^[0-7][0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{25}$/;
    var xid = /^[0-9a-vA-V]{20}$/;
    var ksuid = /^[A-Za-z0-9]{27}$/;
    var nanoid = /^[a-zA-Z0-9_-]{21}$/;
    function nanoidOfLength(length) {
      return new RegExp(`^[a-zA-Z0-9_-]{${length}}$`);
    }
    var duration = /^P(?:(\d+W)|(?!.*W)(?=\d|T\d)(\d+Y)?(\d+M)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+([.,]\d+)?S)?)?)$/;
    var guid = /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;
    var uuid = (version2) => version2 ? new RegExp(`^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-${version2}[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12})$`) : /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/;
    var email = /^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;
    var _emoji = "^(?=[\\s\\S]*[\\p{Extended_Pictographic}\\p{Regional_Indicator}\\u20E3])[\\p{Extended_Pictographic}\\p{Emoji_Component}]+$";
    function emoji() {
      return new RegExp(_emoji, "u");
    }
    var ipv4 = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/;
    var ipv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))$/;
    var cidrv4 = /^((25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/([0-9]|[1-2][0-9]|3[0-2])$/;
    var cidrv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/;
    var base64 = /^$|^(?:[0-9a-zA-Z+/]{4})*(?:(?:[0-9a-zA-Z+/]{2}==)|(?:[0-9a-zA-Z+/]{3}=))?$/;
    var base64url = /^(?:[A-Za-z0-9_-]{4})*(?:[A-Za-z0-9_-]{2,3})?$/;
    var httpProtocol = /^https?$/;
    var e164 = /^\+[1-9]\d{6,14}$/;
    var dateSource = "(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))";
    function anchor(source) {
      return new RegExp(`^${source}$`);
    }
    var date = anchor(dateSource);
    function timeSource(args) {
      let hhmm = "(?:[01]\\d|2[0-3]):[0-5]\\d";
      return typeof args.precision == "number" ? args.precision === -1 ? `${hhmm}` : args.precision === 0 ? `${hhmm}:[0-5]\\d` : `${hhmm}:[0-5]\\d\\.\\d{${args.precision}}` : args.seconds ? `${hhmm}:[0-5]\\d(?:\\.\\d+)?` : `${hhmm}(?::[0-5]\\d(?:\\.\\d+)?)?`;
    }
    function time(args) {
      return new RegExp(`^${timeSource(args)}$`);
    }
    function datetime(args) {
      let opts = ["Z"];
      args.offset && opts.push("([+-](?:[01]\\d|2[0-3]):[0-5]\\d)");
      let qualified = `${timeSource({ precision: args.precision, seconds: true })}(?:${opts.join("|")})`, timeRegex = args.local ? `${qualified}|${timeSource({ precision: args.precision })}` : qualified;
      return new RegExp(`^${dateSource}T(?:${timeRegex})$`);
    }
    var anyString = /^[\s\S]{0,}$/;
    var number = /^-?\d+(?:\.\d+)?$/;
    var boolean = /^(?:true|false)$/i;
    var lowercase = /^[^A-Z]*$/;
    var uppercase = /^[^a-z]*$/;
    var $ZodCheck = $constructor("$ZodCheck", (inst, def) => {
      var _a3;
      inst._zod ?? (inst._zod = {}), inst._zod.def = def, (_a3 = inst._zod).onattach ?? (_a3.onattach = []);
    });
    var _whenHasLength = (payload) => {
      let val = payload.value;
      return !nullish(val) && val.length !== void 0;
    };
    var numericOriginMap = { number: "number", bigint: "bigint", object: "date" };
    var $ZodCheckLessThan = $constructor("$ZodCheckLessThan", (inst, def) => {
      $ZodCheck.init(inst, def);
      let origin = numericOriginMap[typeof def.value];
      inst._zod.check = (payload) => {
        (def.inclusive ? payload.value <= def.value : payload.value < def.value) || payload.issues.push({ origin: numericOriginMap[typeof payload.value] ?? origin, code: "too_big", maximum: typeof def.value == "object" ? def.value.getTime() : def.value, input: payload.value, inclusive: def.inclusive, inst, continue: !def.abort });
      };
    });
    var $ZodCheckGreaterThan = $constructor("$ZodCheckGreaterThan", (inst, def) => {
      $ZodCheck.init(inst, def);
      let origin = numericOriginMap[typeof def.value];
      inst._zod.check = (payload) => {
        (def.inclusive ? payload.value >= def.value : payload.value > def.value) || payload.issues.push({ origin: numericOriginMap[typeof payload.value] ?? origin, code: "too_small", minimum: typeof def.value == "object" ? def.value.getTime() : def.value, input: payload.value, inclusive: def.inclusive, inst, continue: !def.abort });
      };
    });
    var $ZodCheckMultipleOf = $constructor("$ZodCheckMultipleOf", (inst, def) => {
      $ZodCheck.init(inst, def), inst._zod.check = (payload) => {
        if (typeof payload.value != typeof def.value) throw new Error("Cannot mix number and bigint in multiple_of check.");
        (typeof payload.value == "bigint" ? def.value !== BigInt(0) && payload.value % def.value === BigInt(0) : floatSafeRemainder(payload.value, def.value) === 0) || payload.issues.push({ origin: typeof payload.value, code: "not_multiple_of", divisor: def.value, input: payload.value, inst, continue: !def.abort });
      };
    });
    var $ZodCheckNumberFormat = $constructor("$ZodCheckNumberFormat", (inst, def) => {
      $ZodCheck.init(inst, def), def.format = def.format || "float64";
      let isInt = def.format?.includes("int"), origin = isInt ? "int" : "number", [minimum, maximum] = NUMBER_FORMAT_RANGES[def.format];
      inst._zod.check = (payload) => {
        let input = payload.value;
        if (isInt) {
          if (!Number.isInteger(input)) {
            payload.issues.push({ expected: origin, format: def.format, code: "invalid_type", continue: false, input, inst });
            return;
          }
          if (!Number.isSafeInteger(input)) {
            input > 0 ? payload.issues.push({ input, code: "too_big", maximum: Number.MAX_SAFE_INTEGER, note: "Integers must be within the safe integer range.", inst, origin, inclusive: true, continue: !def.abort }) : payload.issues.push({ input, code: "too_small", minimum: Number.MIN_SAFE_INTEGER, note: "Integers must be within the safe integer range.", inst, origin, inclusive: true, continue: !def.abort });
            return;
          }
        }
        input < minimum && payload.issues.push({ origin: "number", input, code: "too_small", minimum, inclusive: true, inst, continue: !def.abort }), input > maximum && payload.issues.push({ origin: "number", input, code: "too_big", maximum, inclusive: true, inst, continue: !def.abort });
      };
    });
    var $ZodCheckMaxLength = $constructor("$ZodCheckMaxLength", (inst, def) => {
      var _a3;
      $ZodCheck.init(inst, def), (_a3 = inst._zod.def).when ?? (_a3.when = _whenHasLength), inst._zod.check = (payload) => {
        let input = payload.value, units = input.length;
        if ((typeof input == "string" && units > def.maximum ? codePointLength(input) : units) <= def.maximum) return;
        let origin = getLengthableOrigin(input);
        payload.issues.push({ origin, code: "too_big", maximum: def.maximum, inclusive: true, input, inst, continue: !def.abort });
      };
    });
    var $ZodCheckMinLength = $constructor("$ZodCheckMinLength", (inst, def) => {
      var _a3;
      $ZodCheck.init(inst, def), (_a3 = inst._zod.def).when ?? (_a3.when = _whenHasLength), inst._zod.check = (payload) => {
        let input = payload.value, units = input.length;
        if ((typeof input == "string" && units >= def.minimum && units < def.minimum * 2 ? codePointLength(input) : units) >= def.minimum) return;
        let origin = getLengthableOrigin(input);
        payload.issues.push({ origin, code: "too_small", minimum: def.minimum, inclusive: true, input, inst, continue: !def.abort });
      };
    });
    var $ZodCheckLengthEquals = $constructor("$ZodCheckLengthEquals", (inst, def) => {
      var _a3;
      $ZodCheck.init(inst, def), (_a3 = inst._zod.def).when ?? (_a3.when = _whenHasLength), inst._zod.check = (payload) => {
        let input = payload.value, units = input.length, length = typeof input == "string" && units >= def.length && units <= def.length * 2 ? codePointLength(input) : units;
        if (length === def.length) return;
        let origin = getLengthableOrigin(input), tooBig = length > def.length;
        payload.issues.push({ origin, ...tooBig ? { code: "too_big", maximum: def.length } : { code: "too_small", minimum: def.length }, inclusive: true, exact: true, input: payload.value, inst, continue: !def.abort });
      };
    });
    var $ZodCheckStringFormat = $constructor("$ZodCheckStringFormat", (inst, def) => {
      var _a3, _b;
      $ZodCheck.init(inst, def), def.pattern ? (_a3 = inst._zod).check ?? (_a3.check = (payload) => {
        def.pattern.lastIndex = 0, !def.pattern.test(payload.value) && payload.issues.push({ origin: "string", code: "invalid_format", format: def.format, input: payload.value, ...def.pattern ? { pattern: def.pattern.toString() } : {}, inst, continue: !def.abort });
      }) : (_b = inst._zod).check ?? (_b.check = () => {
      });
    });
    var $ZodCheckRegex = $constructor("$ZodCheckRegex", (inst, def) => {
      $ZodCheckStringFormat.init(inst, def), inst._zod.check = (payload) => {
        def.pattern.lastIndex = 0, !def.pattern.test(payload.value) && payload.issues.push({ origin: "string", code: "invalid_format", format: "regex", input: payload.value, pattern: def.pattern.toString(), inst, continue: !def.abort });
      };
    });
    var $ZodCheckLowerCase = $constructor("$ZodCheckLowerCase", (inst, def) => {
      def.pattern ?? (def.pattern = lowercase), $ZodCheckStringFormat.init(inst, def);
    });
    var $ZodCheckUpperCase = $constructor("$ZodCheckUpperCase", (inst, def) => {
      def.pattern ?? (def.pattern = uppercase), $ZodCheckStringFormat.init(inst, def);
    });
    var $ZodCheckIncludes = $constructor("$ZodCheckIncludes", (inst, def) => {
      $ZodCheck.init(inst, def);
      let escapedRegex = escapeRegex(def.includes), pattern = new RegExp(typeof def.position == "number" ? `^.{${def.position},}${escapedRegex}` : escapedRegex);
      def.pattern = pattern, inst._zod.check = (payload) => {
        payload.value.includes(def.includes, def.position) || payload.issues.push({ origin: "string", code: "invalid_format", format: "includes", includes: def.includes, input: payload.value, inst, continue: !def.abort });
      };
    });
    var $ZodCheckStartsWith = $constructor("$ZodCheckStartsWith", (inst, def) => {
      $ZodCheck.init(inst, def);
      let pattern = new RegExp(`^${escapeRegex(def.prefix)}.*`);
      def.pattern ?? (def.pattern = pattern), inst._zod.check = (payload) => {
        payload.value.startsWith(def.prefix) || payload.issues.push({ origin: "string", code: "invalid_format", format: "starts_with", prefix: def.prefix, input: payload.value, inst, continue: !def.abort });
      };
    });
    var $ZodCheckEndsWith = $constructor("$ZodCheckEndsWith", (inst, def) => {
      $ZodCheck.init(inst, def);
      let pattern = new RegExp(`.*${escapeRegex(def.suffix)}$`);
      def.pattern ?? (def.pattern = pattern), inst._zod.check = (payload) => {
        payload.value.endsWith(def.suffix) || payload.issues.push({ origin: "string", code: "invalid_format", format: "ends_with", suffix: def.suffix, input: payload.value, inst, continue: !def.abort });
      };
    });
    var $ZodCheckOverwrite = $constructor("$ZodCheckOverwrite", (inst, def) => {
      $ZodCheck.init(inst, def), inst._zod.check = (payload) => {
        payload.value = def.tx(payload.value);
      };
    });
    var Doc = class {
      constructor(args = [], closed = {}) {
        this.content = [], this.indent = 0, this.args = args, this.closed = closed;
      }
      indented(fn) {
        this.indent += 1;
        try {
          fn(this);
        } finally {
          this.indent -= 1;
        }
      }
      write(arg) {
        if (typeof arg == "function") {
          arg(this, { execution: "sync" }), arg(this, { execution: "async" });
          return;
        }
        let lines = arg.split(`
`).filter((x) => x), minIndent = Math.min(...lines.map((x) => x.length - x.trimStart().length)), dedented = lines.map((x) => x.slice(minIndent)).map((x) => " ".repeat(this.indent * 2) + x);
        for (let line of dedented) this.content.push(line);
      }
      compile() {
        let F = Function, content = this?.content ?? [""];
        return new F(...Object.keys(this.closed), `return function (${this.args.join(", ")}) {
${content.join(`
`)}
};`)(...Object.values(this.closed));
      }
    };
    var version = { major: 4, minor: 6, patch: 7 };
    var $ZodType = $constructor("$ZodType", (inst, def) => {
      var _a3;
      inst ?? (inst = {}), inst._zod.def = def, inst._zod.bag = inst._zod.bag || {}, inst._zod.version = version;
      let defChecks = inst._zod.def.checks, checks = inst._zod.traits.has("$ZodCheck") ? [inst, ...defChecks ?? []] : defChecks?.length ? [...defChecks] : [];
      for (let ch of checks) for (let fn of ch._zod.onattach) fn(inst);
      if (checks.length === 0) (_a3 = inst._zod).deferred ?? (_a3.deferred = []), inst._zod.deferred?.push(() => {
        inst._zod.run = inst._zod.parse;
      });
      else {
        let runChecks = (payload, checks2, ctx) => {
          if (payload.memo) return payload;
          let isAborted = aborted(payload), asyncResult;
          for (let ch of checks2) {
            if (ch._zod.def.when) {
              if (explicitlyAborted(payload) || !ch._zod.def.when(payload)) continue;
            } else if (isAborted) continue;
            let currLen = payload.issues.length, _ = ch._zod.check(payload);
            if (_ instanceof Promise && ctx?.async === false) throw new $ZodAsyncError();
            if (asyncResult || _ instanceof Promise) asyncResult = (asyncResult ?? Promise.resolve()).then(async () => {
              await _, payload.issues.length !== currLen && (attachSchema(payload.issues, currLen, inst), isAborted || (isAborted = aborted(payload, currLen)));
            });
            else {
              if (payload.issues.length === currLen) continue;
              attachSchema(payload.issues, currLen, inst), isAborted || (isAborted = aborted(payload, currLen));
            }
          }
          return asyncResult ? asyncResult.then(() => payload) : payload;
        }, handleCanaryResult = (canary, payload, ctx) => {
          if (aborted(canary)) return canary.aborted = true, canary;
          let checkResult = runChecks(payload, checks, ctx);
          if (checkResult instanceof Promise) {
            if (ctx.async === false) throw new $ZodAsyncError();
            return checkResult.then((checkResult2) => inst._zod.parse(checkResult2, ctx));
          }
          return inst._zod.parse(checkResult, ctx);
        };
        inst._zod.run = (payload, ctx) => {
          if (ctx.skipChecks) return inst._zod.parse(payload, ctx);
          if (ctx.direction === "backward") {
            let canary = inst._zod.parse({ value: payload.value, issues: [] }, { ...ctx, skipChecks: true });
            return canary instanceof Promise ? canary.then((canary2) => handleCanaryResult(canary2, payload, ctx)) : handleCanaryResult(canary, payload, ctx);
          }
          let result = inst._zod.parse(payload, ctx);
          if (result instanceof Promise) {
            if (ctx.async === false) throw new $ZodAsyncError();
            return result.then((result2) => runChecks(result2, checks, ctx));
          }
          return runChecks(result, checks, ctx);
        };
      }
    }, { get "~standard"() {
      return hide(this, "~standard", standardProps(this));
    }, set "~standard"(value) {
      own(this, "~standard", value);
    } });
    var toStandardResult = (r, ctx) => r.issues.length ? { issues: r.issues.map((iss) => finalizeIssue(iss, ctx, config())) } : { value: r.value };
    async function validateAsync2(inst, value) {
      let ctx = { async: true };
      return toStandardResult(await inst._zod.run({ value, issues: [] }, ctx), ctx);
    }
    function standardProps(inst) {
      return { validate: (value) => {
        let ctx = { async: false };
        try {
          let r = inst._zod.run({ value, issues: [] }, ctx);
          if (!(r instanceof Promise)) return toStandardResult(r, ctx);
        } catch {
        }
        return validateAsync2(inst, value);
      }, vendor: "zod", version: 1 };
    }
    var $ZodString = $constructor("$ZodString", (inst, def) => {
      $ZodType.init(inst, def), inst._zod.pattern = def.pattern ?? anyString, inst._zod.parse = (payload, _) => {
        if (def.coerce) try {
          payload.value = String(payload.value);
        } catch {
        }
        return typeof payload.value == "string" || payload.issues.push({ expected: "string", code: "invalid_type", input: payload.value, inst }), payload;
      };
    });
    var $ZodStringFormat = $constructor("$ZodStringFormat", (inst, def) => {
      $ZodCheckStringFormat.init(inst, def), $ZodString.init(inst, def);
    });
    var $ZodGUID = $constructor("$ZodGUID", (inst, def) => {
      def.pattern ?? (def.pattern = guid), $ZodStringFormat.init(inst, def);
    });
    var $ZodUUID = $constructor("$ZodUUID", (inst, def) => {
      if (def.version) {
        let v = { v1: 1, v2: 2, v3: 3, v4: 4, v5: 5, v6: 6, v7: 7, v8: 8 }[def.version];
        if (v === void 0) throw new Error(`Invalid UUID version: "${def.version}"`);
        def.pattern ?? (def.pattern = uuid(v));
      } else def.pattern ?? (def.pattern = uuid());
      $ZodStringFormat.init(inst, def);
    });
    var $ZodEmail = $constructor("$ZodEmail", (inst, def) => {
      def.pattern ?? (def.pattern = email), $ZodStringFormat.init(inst, def);
    });
    var URL_BAD_FORMAT = 1;
    var URL_UNPARSEABLE = 2;
    function canParseURL(input) {
      try {
        return typeof URL < "u" && typeof URL.canParse == "function" ? URL.canParse(input) : (new URL(input), true);
      } catch {
        return false;
      }
    }
    function validateURL(trimmed, def) {
      return !("normalize" in def) && !("hostname" in def) && !("protocol" in def) ? canParseURL(trimmed) || URL_UNPARSEABLE : parseURLObject(trimmed, def);
    }
    function parseURLObject(trimmed, def) {
      if (!def.normalize && def.protocol?.source === httpProtocol.source && !/^https?:\/\//i.test(trimmed)) return URL_BAD_FORMAT;
      try {
        if (typeof URL < "u") {
          let URLStatic = URL;
          if (typeof URLStatic.parse == "function") return URLStatic.parse(trimmed) ?? URL_UNPARSEABLE;
        }
        return new URL(trimmed);
      } catch {
        return URL_UNPARSEABLE;
      }
    }
    var asciiTabOrNewline = /[\t\n\r]/g;
    function stripTabAndNewline(value) {
      return value.replace(asciiTabOrNewline, "");
    }
    function urlHostnameOk(url, hostname) {
      return hostname.lastIndex = 0, hostname.test(url.hostname);
    }
    function urlProtocolOk(url, protocol) {
      return protocol.lastIndex = 0, protocol.test(url.protocol.endsWith(":") ? url.protocol.slice(0, -1) : url.protocol);
    }
    var $ZodURL = $constructor("$ZodURL", (inst, def) => {
      $ZodStringFormat.init(inst, def), inst._zod.check = (payload) => {
        try {
          let trimmed = payload.value.trim(), url = validateURL(trimmed, def);
          if (url === URL_BAD_FORMAT) {
            payload.issues.push({ code: "invalid_format", format: "url", note: "Invalid URL format", input: payload.value, inst, continue: !def.abort });
            return;
          }
          if (url === URL_UNPARSEABLE) {
            payload.issues.push({ code: "invalid_format", format: "url", input: payload.value, inst, continue: !def.abort });
            return;
          }
          if (url === true) {
            payload.value = stripTabAndNewline(trimmed);
            return;
          }
          def.hostname && !urlHostnameOk(url, def.hostname) && payload.issues.push({ code: "invalid_format", format: "url", note: "Invalid hostname", pattern: def.hostname.source, input: payload.value, inst, continue: !def.abort }), def.protocol && !urlProtocolOk(url, def.protocol) && payload.issues.push({ code: "invalid_format", format: "url", note: "Invalid protocol", pattern: def.protocol.source, input: payload.value, inst, continue: !def.abort }), payload.value = def.normalize ? url.href : stripTabAndNewline(trimmed);
          return;
        } catch {
          payload.issues.push({ code: "invalid_format", format: "url", input: payload.value, inst, continue: !def.abort });
        }
      };
    });
    var $ZodEmoji = $constructor("$ZodEmoji", (inst, def) => {
      def.pattern ?? (def.pattern = emoji()), $ZodStringFormat.init(inst, def);
    });
    var $ZodNanoID = $constructor("$ZodNanoID", (inst, def) => {
      if (def.length !== void 0 && (!Number.isInteger(def.length) || def.length < 1)) throw new Error(`Invalid nanoid length: ${def.length}`);
      def.pattern ?? (def.pattern = def.length === void 0 ? nanoid : nanoidOfLength(def.length)), $ZodStringFormat.init(inst, def);
    });
    var $ZodCUID = $constructor("$ZodCUID", (inst, def) => {
      def.pattern ?? (def.pattern = cuid), $ZodStringFormat.init(inst, def);
    });
    var $ZodCUID2 = $constructor("$ZodCUID2", (inst, def) => {
      def.pattern ?? (def.pattern = cuid2), $ZodStringFormat.init(inst, def);
    });
    var $ZodULID = $constructor("$ZodULID", (inst, def) => {
      def.pattern ?? (def.pattern = ulid), $ZodStringFormat.init(inst, def);
    });
    var $ZodXID = $constructor("$ZodXID", (inst, def) => {
      def.pattern ?? (def.pattern = xid), $ZodStringFormat.init(inst, def);
    });
    var $ZodKSUID = $constructor("$ZodKSUID", (inst, def) => {
      def.pattern ?? (def.pattern = ksuid), $ZodStringFormat.init(inst, def);
    });
    var $ZodISODateTime = $constructor("$ZodISODateTime", (inst, def) => {
      def.pattern ?? (def.pattern = datetime(def)), $ZodStringFormat.init(inst, def);
    });
    var $ZodISODate = $constructor("$ZodISODate", (inst, def) => {
      def.pattern ?? (def.pattern = date), $ZodStringFormat.init(inst, def);
    });
    var $ZodISOTime = $constructor("$ZodISOTime", (inst, def) => {
      def.pattern ?? (def.pattern = time(def)), $ZodStringFormat.init(inst, def);
    });
    var $ZodISODuration = $constructor("$ZodISODuration", (inst, def) => {
      def.pattern ?? (def.pattern = duration), $ZodStringFormat.init(inst, def);
    });
    var $ZodIPv4 = $constructor("$ZodIPv4", (inst, def) => {
      def.pattern ?? (def.pattern = ipv4), $ZodStringFormat.init(inst, def);
    });
    var ipv6Alphabet = /^[0-9a-fA-F:.]+$/;
    function isValidIPv6(value) {
      return ipv6Alphabet.test(value) ? canParseURL(`http://[${value}]`) : false;
    }
    var $ZodIPv6 = $constructor("$ZodIPv6", (inst, def) => {
      def.pattern ?? (def.pattern = ipv6), $ZodStringFormat.init(inst, def), inst._zod.check = (payload) => {
        isValidIPv6(payload.value) || payload.issues.push({ code: "invalid_format", format: "ipv6", input: payload.value, inst, continue: !def.abort });
      };
    });
    var $ZodCIDRv4 = $constructor("$ZodCIDRv4", (inst, def) => {
      def.pattern ?? (def.pattern = cidrv4), $ZodStringFormat.init(inst, def);
    });
    function isValidCIDRv6(value) {
      let parts = value.split("/");
      if (parts.length !== 2) return false;
      let [address, prefix] = parts;
      if (!prefix) return false;
      let prefixNum = Number(prefix);
      return `${prefixNum}` !== prefix || prefixNum < 0 || prefixNum > 128 ? false : isValidIPv6(address);
    }
    var $ZodCIDRv6 = $constructor("$ZodCIDRv6", (inst, def) => {
      def.pattern ?? (def.pattern = cidrv6), $ZodStringFormat.init(inst, def), inst._zod.check = (payload) => {
        isValidCIDRv6(payload.value) || payload.issues.push({ code: "invalid_format", format: "cidrv6", input: payload.value, inst, continue: !def.abort });
      };
    });
    function isValidBase64(data) {
      if (data === "") return true;
      if (/\s/.test(data) || data.length % 4 !== 0) return false;
      try {
        return atob(data), true;
      } catch {
        return false;
      }
    }
    var base64Charset = /^[0-9a-zA-Z+/]*={0,2}$/;
    var $ZodBase64 = $constructor("$ZodBase64", (inst, def) => {
      def.pattern ?? (def.pattern = base64Charset), $ZodStringFormat.init(inst, def), inst._zod.check = (payload) => {
        isValidBase64(payload.value) || payload.issues.push({ code: "invalid_format", format: "base64", input: payload.value, inst, continue: !def.abort });
      };
    });
    var base64urlCharset = /^[A-Za-z0-9_-]*$/;
    function isValidBase64URL(data) {
      if (!base64urlCharset.test(data)) return false;
      let base642 = data.replace(/[-_]/g, (c) => c === "-" ? "+" : "/"), padded = base642.padEnd(Math.ceil(base642.length / 4) * 4, "=");
      return isValidBase64(padded);
    }
    var $ZodBase64URL = $constructor("$ZodBase64URL", (inst, def) => {
      def.pattern ?? (def.pattern = base64urlCharset), $ZodStringFormat.init(inst, def), inst._zod.check = (payload) => {
        isValidBase64URL(payload.value) || payload.issues.push({ code: "invalid_format", format: "base64url", input: payload.value, inst, continue: !def.abort });
      };
    });
    var $ZodE164 = $constructor("$ZodE164", (inst, def) => {
      def.pattern ?? (def.pattern = e164), $ZodStringFormat.init(inst, def);
    });
    function isValidJWT(token, algorithm = null) {
      try {
        let tokensParts = token.split(".");
        if (tokensParts.length !== 3) return false;
        let [header] = tokensParts;
        if (!header) return false;
        let parsedHeader = JSON.parse(atob(header));
        return !("typ" in parsedHeader && parsedHeader?.typ !== "JWT" || !parsedHeader.alg || algorithm && (!("alg" in parsedHeader) || parsedHeader.alg !== algorithm));
      } catch {
        return false;
      }
    }
    var $ZodJWT = $constructor("$ZodJWT", (inst, def) => {
      $ZodStringFormat.init(inst, def), inst._zod.check = (payload) => {
        isValidJWT(payload.value, def.alg) || payload.issues.push({ code: "invalid_format", format: "jwt", input: payload.value, inst, continue: !def.abort });
      };
    });
    var $ZodNumber = $constructor("$ZodNumber", (inst, def) => {
      $ZodType.init(inst, def), inst._zod.pattern = number, inst._zod.parse = (payload, _ctx) => {
        if (def.coerce) try {
          payload.value = Number(payload.value);
        } catch {
        }
        let input = payload.value;
        if (typeof input == "number" && !Number.isNaN(input) && Number.isFinite(input)) return payload;
        let received = typeof input == "number" ? Number.isNaN(input) ? "NaN" : Number.isFinite(input) ? void 0 : String(input) : void 0;
        return payload.issues.push({ expected: "number", code: "invalid_type", input, inst, ...received ? { received } : {} }), payload;
      };
    });
    var $ZodNumberFormat = $constructor("$ZodNumberFormat", (inst, def) => {
      $ZodCheckNumberFormat.init(inst, def), $ZodNumber.init(inst, def);
    });
    var $ZodBoolean = $constructor("$ZodBoolean", (inst, def) => {
      $ZodType.init(inst, def), inst._zod.pattern = boolean, inst._zod.parse = (payload, _ctx) => {
        if (def.coerce) try {
          payload.value = !!payload.value;
        } catch {
        }
        let input = payload.value;
        return typeof input == "boolean" || payload.issues.push({ expected: "boolean", code: "invalid_type", input, inst }), payload;
      };
    });
    var $ZodUnknown = $constructor("$ZodUnknown", (inst, def) => {
      $ZodType.init(inst, def), inst._zod.parse = (payload) => payload;
    });
    var $ZodNever = $constructor("$ZodNever", (inst, def) => {
      $ZodType.init(inst, def), inst._zod.parse = (payload, _ctx) => (payload.issues.push({ expected: "never", code: "invalid_type", input: payload.value, inst }), payload);
    });
    function capSize(inst, size) {
      let caps = sizeCaps(inst._zod.def.checks);
      if (!caps.length) return;
      let cap = Math.min(...caps.map((c) => c[0])), parse2 = inst._zod.parse;
      inst._zod.parse = (payload, ctx) => {
        let n = size(payload.value);
        if (n > cap && !ctx?.skipChecks && ctx?.direction !== "backward") {
          for (let [max, ch] of sizeCaps(inst._zod.def.checks)) if (n > max && ch._zod.def.when(payload)) {
            let start = payload.issues.length;
            return ch._zod.check(payload), payload.issues[start].continue = false, attachSchema(payload.issues, start, inst), payload;
          }
        }
        return parse2(payload, ctx);
      };
    }
    var arraySize = (input) => Array.isArray(input) ? input.length : -1;
    function handleArrayResult(result, final, index) {
      result.issues.length && final.issues.push(...prefixIssues(index, result.issues)), final.value[index] = result.value;
    }
    var $ZodArray = $constructor("$ZodArray", (inst, def) => {
      $ZodType.init(inst, def);
      let memo2 = globalConfig.memoizer;
      memo2?.attach(inst), inst._zod.parse = (payload, ctx) => {
        let input = payload.value;
        if (!Array.isArray(input)) return payload.issues.push({ expected: "array", code: "invalid_type", input, inst }), payload;
        payload.value = memo2 ? memo2.alloc(inst, payload, Array(input.length), ctx) : Array(input.length);
        let proms = [], abortEarly = ctx?.abortEarly;
        for (let i = 0; i < input.length; i++) {
          let item = input[i], result = def.element._zod.run({ value: item, issues: [] }, ctx);
          if (result instanceof Promise) proms.push(result.then((result2) => handleArrayResult(result2, payload, i)));
          else if (handleArrayResult(result, payload, i), abortEarly && result.issues.length !== 0 && aborted(result)) break;
        }
        return proms.length ? Promise.all(proms).then(() => payload) : payload;
      }, capSize(inst, arraySize);
    });
    function handlePropertyResult(result, final, key, input, optin, optout) {
      let isPresent = key in input, isOptionalOut = optout === "optional";
      if (!(!isPresent && isOptionalOut && optin === "optional")) {
        if (result.issues.length) {
          if (optin !== void 0 && isOptionalOut && !isPresent) return;
          final.issues.push(...prefixIssues(key, result.issues));
        }
        if (!isPresent && optin === void 0) {
          result.issues.length || final.issues.push({ code: "invalid_type", expected: "nonoptional", input: void 0, path: [key] });
          return;
        }
        result.value === void 0 ? (isPresent || optin === "defaulted" && !isOptionalOut) && (final.value[key] = void 0) : final.value[key] = result.value;
      }
    }
    var NO_SYMBOL_KEYS = [];
    function normalizeDef(def) {
      let keys = Object.keys(def.shape), ownSymbols = Object.getOwnPropertySymbols(def.shape), symbolKeys = ownSymbols.length ? ownSymbols : NO_SYMBOL_KEYS, allKeys = symbolKeys.length ? [...keys, ...symbolKeys] : keys;
      for (let k of allKeys) if (!def.shape?.[k]?._zod?.traits?.has("$ZodType")) throw new Error(`Invalid element at key "${String(k)}": expected a Zod schema`);
      let okeys = optionalKeys(def.shape);
      return { ...def, allKeys, symbolKeys, keySet: new Set(keys), numKeys: keys.length, optionalKeys: new Set(okeys) };
    }
    function handleCatchall(proms, input, payload, ctx, def, inst, abortEarly) {
      let unrecognized = [], keySet = def.keySet, _catchall = def.catchall._zod, t = _catchall.def.type, optin = _catchall.optin, optout = _catchall.optout, seen = 0;
      for (let key in input) {
        if (abortEarly && payload.issues.length !== seen) {
          if (aborted(payload, seen)) break;
          seen = payload.issues.length;
        }
        if (keySet.has(key)) continue;
        if (key === "__proto__") {
          t === "never" && unrecognized.push(key);
          continue;
        }
        if (t === "never") {
          unrecognized.push(key);
          continue;
        }
        let r = _catchall.run({ value: input[key], issues: [] }, ctx);
        r instanceof Promise ? proms.push(r.then((r2) => handlePropertyResult(r2, payload, key, input, optin, optout))) : handlePropertyResult(r, payload, key, input, optin, optout);
      }
      return unrecognized.length && payload.issues.push({ code: "unrecognized_keys", keys: unrecognized, input, inst, continue: true }), proms.length ? Promise.all(proms).then(() => payload) : payload;
    }
    var $ZodObject = $constructor("$ZodObject", (inst, def) => {
      $ZodType.init(inst, def);
      let desc = Object.getOwnPropertyDescriptor(def, "shape"), sh = desc?.get ? desc.get.raw : def.shape ?? {};
      if (sh) {
        let get = () => {
          let newSh = { ...sh };
          return Object.defineProperty(def, "shape", { value: newSh }), get.raw = newSh, newSh;
        };
        get.raw = sh, Object.defineProperty(def, "shape", { get });
      }
      let _normalized = cached(() => normalizeDef(def));
      defineLazyInternal(inst, "propValues", (zod) => {
        let shape = zod.def.shape, propValues = {};
        for (let key in shape) {
          let field = shape[key]._zod;
          if (field.values) {
            Object.prototype.hasOwnProperty.call(propValues, key) || assignProp(propValues, key, /* @__PURE__ */ new Set());
            for (let v of field.values) propValues[key].add(v);
            field.optin !== void 0 && propValues[key].add(void 0);
          }
        }
        return propValues;
      });
      let isObject2 = isObject, catchall = def.catchall, value, memo2 = globalConfig.memoizer;
      memo2?.attach(inst), inst._zod.parse = (payload, ctx) => {
        value ?? (value = _normalized.value);
        let input = payload.value;
        if (!isObject2(input)) return payload.issues.push({ expected: "object", code: "invalid_type", input, inst }), payload;
        payload.value = memo2 ? memo2.alloc(inst, payload, {}, ctx) : {};
        let proms = [], shape = value.shape, abortEarly = ctx?.abortEarly, seen = payload.issues.length;
        for (let key of value.allKeys) {
          if (abortEarly && payload.issues.length !== seen) {
            if (aborted(payload, seen)) break;
            seen = payload.issues.length;
          }
          if (key === "__proto__") continue;
          let el = shape[key], optin = el._zod.optin, optout = el._zod.optout, r = el._zod.run({ value: input[key], issues: [] }, ctx);
          r instanceof Promise ? proms.push(r.then((r2) => handlePropertyResult(r2, payload, key, input, optin, optout))) : handlePropertyResult(r, payload, key, input, optin, optout);
        }
        return catchall ? handleCatchall(proms, input, payload, ctx, _normalized.value, inst, abortEarly === true) : proms.length ? Promise.all(proms).then(() => payload) : payload;
      };
    });
    var $ZodObjectJIT = $constructor("$ZodObjectJIT", (inst, def) => {
      $ZodObject.init(inst, def);
      let superParse = inst._zod.parse, _normalized = cached(() => normalizeDef(def)), memo2 = globalConfig.memoizer, generateFastpass = (shape) => {
        let normalized = _normalized.value, syms = normalized.symbolKeys, doc = new Doc(["payload", "ctx"], { shape, inst, memo: memo2, syms }), parseStr = (k) => `shape[${k}]._zod.run({ value: input[${k}], issues: [] }, ctx)`, prefixStr = (id, k) => `
          let ${id}_ab = false;
          for (let i = 0; i < ${id}.issues.length; i++) {
            const iss = ${id}.issues[i];
            iss.path = iss.path ? [${k}, ...iss.path] : [${k}];
            payload.issues.push(iss);
            if (iss.continue !== true) ${id}_ab = true;
          }
          if (${id}_ab && ctx && ctx.abortEarly) {
            payload.value = newResult;
            return payload;
          }`;
        doc.write("const input = payload.value;");
        let ids = /* @__PURE__ */ Object.create(null), counter = 0;
        for (let key of normalized.allKeys) ids[key] = `key_${counter++}`;
        doc.write(memo2 ? "const newResult = memo.alloc(inst, payload, {}, ctx);" : "const newResult = {};");
        for (let key of normalized.allKeys) {
          if (key === "__proto__") continue;
          let id = ids[key], k = typeof key == "symbol" ? `syms[${syms.indexOf(key)}]` : esc(key), isPresent = `${k} in input`, schema = shape[key], optin = schema?._zod?.optin, isOptionalIn = optin !== void 0, isOptionalOut = schema?._zod?.optout === "optional";
          if (doc.write(`const ${id} = ${parseStr(k)};`), isOptionalIn && isOptionalOut) {
            let assign = optin === "optional" ? `${id}_present` : `${id}.value !== undefined || ${id}_present`;
            doc.write(`
        const ${id}_present = ${isPresent};
        if (!${id}.issues.length || ${id}_present) {
          if (${id}.issues.length) {${prefixStr(id, k)}
          }

          if (${assign}) {
            newResult[${k}] = ${id}.value;
          }
        }

      `);
          } else isOptionalIn ? (doc.write(`
        if (${id}.issues.length) {${prefixStr(id, k)}
        }
      `), optin === "defaulted" ? doc.write(`newResult[${k}] = ${id}.value;`) : doc.write(`
        if (${id}.value !== undefined || ${isPresent}) {
          newResult[${k}] = ${id}.value;
        }
      `)) : doc.write(`
        const ${id}_present = ${isPresent};
        if (${id}.issues.length) {${prefixStr(id, k)}
        }
        if (!${id}_present && !${id}.issues.length) {
          payload.issues.push({
            code: "invalid_type",
            expected: "nonoptional",
            input: undefined,
            path: [${k}]
          });
          if (ctx && ctx.abortEarly) {
            payload.value = newResult;
            return payload;
          }
        }

        if (${id}_present) {
          newResult[${k}] = ${id}.value;
        }

      `);
        }
        return doc.write("payload.value = newResult;"), doc.write("return payload;"), doc.compile();
      }, fastpass, isObject2 = isObject, jit = !globalConfig.jitless, fastEnabled = jit && allowsEval.value, catchall = def.catchall, value;
      inst._zod.parse = (payload, ctx) => {
        value ?? (value = _normalized.value);
        let input = payload.value;
        return isObject2(input) ? jit && fastEnabled && ctx?.async === false && ctx.jitless !== true ? (fastpass || (fastpass = generateFastpass(def.shape)), payload = fastpass(payload, ctx), catchall ? handleCatchall([], input, payload, ctx, value, inst, ctx?.abortEarly === true) : payload) : superParse(payload, ctx) : (payload.issues.push({ expected: "object", code: "invalid_type", input, inst }), payload);
      };
    });
    function handleUnionResults(results, final, inst, ctx) {
      for (let result of results) if (result.issues.length === 0) return final.value = result.value, final;
      let nonaborted = results.filter((r) => !aborted(r));
      return nonaborted.length === 1 ? (final.value = nonaborted[0].value, nonaborted[0]) : (final.issues.push({ code: "invalid_union", input: final.value, inst, errors: results.map((result) => result.issues.map((iss) => finalizeIssue(iss, ctx, config()))) }), final);
    }
    var $ZodUnion = $constructor("$ZodUnion", (inst, def) => {
      $ZodType.init(inst, def), defineLazyInternal(inst, "optin", (zod) => zod.def.options.some((o) => o._zod.optin === "defaulted") ? "defaulted" : zod.def.options.some((o) => o._zod.optin !== void 0) ? "optional" : void 0), defineLazyInternal(inst, "optout", (zod) => zod.def.options.some((o) => o._zod.optout === "optional") ? "optional" : void 0), defineLazyInternal(inst, "values", (zod) => {
        if (zod.def.options.every((o) => o._zod.values)) return new Set(zod.def.options.flatMap((option) => Array.from(option._zod.values)));
      }), defineLazyInternal(inst, "pattern", (zod) => {
        if (zod.def.options.every((o) => o._zod.pattern)) {
          let patterns = zod.def.options.map((o) => o._zod.pattern);
          return new RegExp(`^(${patterns.map((p) => cleanRegex(p.source)).join("|")})$`);
        }
      });
      let first = def.options.length === 1 ? def.options[0]._zod.run : null;
      inst._zod.parse = (payload, ctx) => {
        if (first) return first(payload, ctx);
        let async = false, results = [];
        for (let option of def.options) {
          let result = option._zod.run({ value: payload.value, issues: [] }, ctx);
          if (result instanceof Promise) results.push(result), async = true;
          else {
            if (result.issues.length === 0) return result;
            results.push(result);
          }
        }
        return async ? Promise.all(results).then((results2) => handleUnionResults(results2, payload, inst, ctx)) : handleUnionResults(results, payload, inst, ctx);
      };
    });
    var $ZodIntersection = $constructor("$ZodIntersection", (inst, def) => {
      $ZodType.init(inst, def), inst._zod.parse = (payload, ctx) => {
        let input = payload.value, left = def.left._zod.run({ value: input, issues: [] }, ctx), right = def.right._zod.run({ value: input, issues: [] }, ctx);
        return left instanceof Promise || right instanceof Promise ? Promise.all([left, right]).then(([left2, right2]) => handleIntersectionResults(payload, left2, right2)) : handleIntersectionResults(payload, left, right);
      };
    });
    function mergeValues(a, b) {
      if (a === b) return { valid: true, data: a };
      if (a instanceof Date && b instanceof Date && +a == +b) return { valid: true, data: a };
      if (isPlainObject(a) && isPlainObject(b)) {
        let bKeys = Object.keys(b), sharedKeys = Object.keys(a).filter((key) => bKeys.indexOf(key) !== -1), newObj = { ...a, ...b };
        Object.prototype.hasOwnProperty.call(newObj, "__proto__") && delete newObj.__proto__;
        for (let key of sharedKeys) {
          if (key === "__proto__") continue;
          let sharedValue = mergeValues(a[key], b[key]);
          if (!sharedValue.valid) return { valid: false, mergeErrorPath: [key, ...sharedValue.mergeErrorPath] };
          newObj[key] = sharedValue.data;
        }
        return { valid: true, data: newObj };
      }
      if (Array.isArray(a) && Array.isArray(b)) {
        if (a.length !== b.length) return { valid: false, mergeErrorPath: [] };
        let newArray = [];
        for (let index = 0; index < a.length; index++) {
          let itemA = a[index], itemB = b[index], sharedValue = mergeValues(itemA, itemB);
          if (!sharedValue.valid) return { valid: false, mergeErrorPath: [index, ...sharedValue.mergeErrorPath] };
          newArray.push(sharedValue.data);
        }
        return { valid: true, data: newArray };
      }
      return { valid: false, mergeErrorPath: [] };
    }
    function handleIntersectionResults(result, left, right) {
      let unrecKeys = /* @__PURE__ */ new Map(), unrecIssue, keyIssues = /* @__PURE__ */ new Map(), collect = (iss, side) => {
        let keys;
        if (iss.code === "unrecognized_keys" && !iss.path?.length) unrecIssue ?? (unrecIssue = iss), keys = iss.keys;
        else if (iss.code === "invalid_key" && iss.origin === "record" && iss.path?.length === 1) {
          let k = String(iss.path[0]);
          keyIssues.has(k) || keyIssues.set(k, iss), keys = [k];
        } else return false;
        for (let k of keys) unrecKeys.has(k) || unrecKeys.set(k, {}), unrecKeys.get(k)[side] = true;
        return true;
      };
      for (let iss of left.issues) collect(iss, "l") || result.issues.push(iss);
      for (let iss of right.issues) collect(iss, "r") || result.issues.push(iss);
      let bothKeys = [...unrecKeys].filter(([, f]) => f.l && f.r).map(([k]) => k);
      if (bothKeys.length) {
        let aggregated = unrecIssue ? bothKeys.filter((k) => unrecIssue.keys.includes(k)) : [];
        aggregated.length && result.issues.push({ ...unrecIssue, keys: aggregated });
        for (let k of bothKeys) !aggregated.includes(k) && keyIssues.has(k) && result.issues.push(keyIssues.get(k));
      }
      let merged = mergeValues(left.value, right.value);
      if (!merged.valid) {
        if (aborted(result)) return result;
        throw new Error(`Unmergable intersection. Error path: ${JSON.stringify(merged.mergeErrorPath)}`);
      }
      return result.value = merged.data, result;
    }
    var $ZodEnum = $constructor("$ZodEnum", (inst, def) => {
      $ZodType.init(inst, def);
      let values = getEnumValues(def.entries), valuesSet = new Set(values);
      inst._zod.values = valuesSet, defineLazyInternal(inst, "pattern", (zod) => {
        let patternValues = getEnumValues(zod.def.entries).filter((k) => propertyKeyTypes.has(typeof k));
        return new RegExp(patternValues.length ? `^(${patternValues.map((o) => escapeRegex(o.toString())).join("|")})$` : "^[^\\s\\S]$");
      }), inst._zod.parse = (payload, _ctx) => {
        let input = payload.value;
        return valuesSet.has(input) || payload.issues.push({ code: "invalid_value", values, input, inst }), payload;
      };
    });
    var $ZodLiteral = $constructor("$ZodLiteral", (inst, def) => {
      $ZodType.init(inst, def);
      let values = new Set(def.values);
      inst._zod.values = values, defineLazyInternal(inst, "pattern", (zod) => {
        let vals = zod.def.values;
        return new RegExp(vals.length ? `^(${vals.map((o) => typeof o == "string" ? escapeRegex(o) : o ? escapeRegex(o.toString()) : String(o)).join("|")})$` : "^[^\\s\\S]$");
      }), inst._zod.parse = (payload, _ctx) => {
        let input = payload.value;
        return values.has(input) || payload.issues.push({ code: "invalid_value", values: def.values, input, inst }), payload;
      };
    });
    var $ZodTransform = $constructor("$ZodTransform", (inst, def) => {
      $ZodType.init(inst, def), inst._zod.optin = "optional", globalConfig.memoizer?.guard(inst), inst._zod.parse = (payload, ctx) => {
        if (ctx.direction === "backward") throw new $ZodEncodeError(inst.constructor.name);
        let _out = def.transform(payload.value, payload);
        if (ctx.async) return (_out instanceof Promise ? _out : Promise.resolve(_out)).then((output2) => (payload.value = output2, payload));
        if (_out instanceof Promise) throw new $ZodAsyncError();
        return payload.value = _out, payload;
      };
    });
    function handleOptionalResult(payload, result) {
      return payload.value = result.issues.length ? void 0 : result.value, payload;
    }
    var $ZodOptional = $constructor("$ZodOptional", (inst, def) => {
      $ZodType.init(inst, def), defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional"), inst._zod.optout = "optional", defineLazyInternal(inst, "values", (zod) => {
        let values = zod.def.innerType._zod.values;
        return values ? /* @__PURE__ */ new Set([...values, void 0]) : void 0;
      }), defineLazyInternal(inst, "pattern", (zod) => {
        let pattern = zod.def.innerType._zod.pattern;
        return pattern ? new RegExp(`^(${cleanRegex(pattern.source)})?$`) : void 0;
      }), inst._zod.parse = (payload, ctx) => {
        if (payload.value === void 0) {
          if (def.innerType._zod.optin !== "defaulted") return payload;
          let result = def.innerType._zod.run({ value: payload.value, issues: [] }, ctx);
          return result instanceof Promise ? result.then((result2) => handleOptionalResult(payload, result2)) : handleOptionalResult(payload, result);
        }
        return def.innerType._zod.run(payload, ctx);
      };
    });
    var $ZodExactOptional = $constructor("$ZodExactOptional", (inst, def) => {
      $ZodOptional.init(inst, def), defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values), defineLazyInternal(inst, "pattern", (zod) => zod.def.innerType._zod.pattern), inst._zod.parse = (payload, ctx) => def.innerType._zod.run(payload, ctx);
    });
    var $ZodNullable = $constructor("$ZodNullable", (inst, def) => {
      $ZodType.init(inst, def), defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin), defineLazyInternal(inst, "optout", (zod) => zod.def.innerType._zod.optout), defineLazyInternal(inst, "pattern", (zod) => {
        let pattern = zod.def.innerType._zod.pattern;
        return pattern ? new RegExp(`^(${cleanRegex(pattern.source)}|null)$`) : void 0;
      }), defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values ? /* @__PURE__ */ new Set([...zod.def.innerType._zod.values, null]) : void 0), inst._zod.parse = (payload, ctx) => payload.value === null ? payload : def.innerType._zod.run(payload, ctx);
    });
    var $ZodDefault = $constructor("$ZodDefault", (inst, def) => {
      $ZodType.init(inst, def), inst._zod.optin = "defaulted", defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values), inst._zod.parse = (payload, ctx) => {
        if (ctx.direction === "backward") return def.innerType._zod.run(payload, ctx);
        if (payload.value === void 0) return payload.value = def.defaultValue, payload;
        let result = def.innerType._zod.run(payload, ctx);
        return result instanceof Promise ? result.then((result2) => handleDefaultResult(result2, def)) : handleDefaultResult(result, def);
      };
    });
    function handleDefaultResult(payload, def) {
      return payload.value === void 0 && (payload.value = def.defaultValue), payload;
    }
    var $ZodPrefault = $constructor("$ZodPrefault", (inst, def) => {
      $ZodType.init(inst, def), inst._zod.optin = "defaulted", defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values), inst._zod.parse = (payload, ctx) => (ctx.direction === "backward" || payload.value === void 0 && (payload.value = def.defaultValue), def.innerType._zod.run(payload, ctx));
    });
    var $ZodNonOptional = $constructor("$ZodNonOptional", (inst, def) => {
      $ZodType.init(inst, def), defineLazyInternal(inst, "values", (zod) => {
        let v = zod.def.innerType._zod.values;
        return v ? new Set([...v].filter((x) => x !== void 0)) : void 0;
      }), inst._zod.parse = (payload, ctx) => {
        let result = def.innerType._zod.run(payload, ctx);
        return result instanceof Promise ? result.then((result2) => handleNonOptionalResult(result2, inst)) : handleNonOptionalResult(result, inst);
      };
    });
    function handleNonOptionalResult(payload, inst) {
      return !payload.issues.length && payload.value === void 0 && payload.issues.push({ code: "invalid_type", expected: "nonoptional", input: payload.value, inst }), payload;
    }
    function handleCatchResult(payload, result, def, ctx) {
      return result.issues.length ? (payload.value = def.catchValue({ ...result, value: payload.value, error: { issues: result.issues.map((iss) => finalizeIssue(iss, ctx, config())) }, input: payload.value }), payload) : (payload.value = result.value, result.memo && (payload.memo = true), payload);
    }
    var $ZodCatch = $constructor("$ZodCatch", (inst, def) => {
      $ZodType.init(inst, def), defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional"), defineLazyInternal(inst, "optout", (zod) => zod.def.innerType._zod.optout), defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values), inst._zod.parse = (payload, ctx) => {
        if (ctx.direction === "backward") return def.innerType._zod.run(payload, ctx);
        let result = def.innerType._zod.run({ value: payload.value, issues: [] }, ctx);
        return result instanceof Promise ? result.then((result2) => handleCatchResult(payload, result2, def, ctx)) : handleCatchResult(payload, result, def, ctx);
      };
    });
    var $ZodPipe = $constructor("$ZodPipe", (inst, def) => {
      $ZodType.init(inst, def), defineLazyInternal(inst, "values", (zod) => zod.def.in._zod.values), defineLazyInternal(inst, "optin", (zod) => zod.def.in._zod.optin), defineLazyInternal(inst, "optout", (zod) => zod.def.out._zod.optout), defineLazyInternal(inst, "propValues", (zod) => zod.def.in._zod.propValues), inst._zod.parse = (payload, ctx) => {
        if (ctx.direction === "backward") {
          let right = def.out._zod.run(payload, ctx);
          return right instanceof Promise ? right.then((right2) => handlePipeResult(right2, def.in, ctx)) : handlePipeResult(right, def.in, ctx);
        }
        let left = def.in._zod.run(payload, ctx);
        return left instanceof Promise ? left.then((left2) => handlePipeResult(left2, def.out, ctx)) : handlePipeResult(left, def.out, ctx);
      };
    });
    function handlePipeResult(left, next2, ctx) {
      return left.issues.some((iss) => iss.code !== "unrecognized_keys") ? (left.aborted = true, left) : next2._zod.run({ value: left.value, issues: left.issues }, ctx);
    }
    var $ZodReadonly = $constructor("$ZodReadonly", (inst, def) => {
      $ZodType.init(inst, def), defineLazyInternal(inst, "propValues", (zod) => zod.def.innerType._zod.propValues), defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values), defineLazyInternal(inst, "optin", (zod) => zod.def.innerType?._zod?.optin), defineLazyInternal(inst, "optout", (zod) => zod.def.innerType?._zod?.optout), inst._zod.parse = (payload, ctx) => {
        if (ctx.direction === "backward") return def.innerType._zod.run(payload, ctx);
        let result = def.innerType._zod.run(payload, ctx);
        return result instanceof Promise ? result.then(handleReadonlyResult) : handleReadonlyResult(result);
      };
    });
    function handleReadonlyResult(payload) {
      return payload.memo || (payload.value = Object.freeze(payload.value)), payload;
    }
    var $ZodCustom = $constructor("$ZodCustom", (inst, def) => {
      $ZodCheck.init(inst, def), $ZodType.init(inst, def), inst._zod.parse = (payload, _) => payload, inst._zod.check = (payload) => {
        let input = payload.value, r = def.fn(input);
        if (r instanceof Promise) return r.then((r2) => handleRefineResult(r2, payload, input, inst));
        handleRefineResult(r, payload, input, inst);
      };
    });
    function handleRefineResult(result, payload, input, inst) {
      if (!result) {
        let _iss = { code: "custom", input, inst, path: [...inst._zod.def.path ?? []], continue: !inst._zod.def.abort };
        inst._zod.def.params && (_iss.params = inst._zod.def.params), payload.issues.push(issue(_iss));
      }
    }
    var $ZodCyclicError = class extends Error {
      constructor() {
        super("Cannot parse a reference cycle that closes through a transform"), this.name = "ZodCyclicError";
      }
    };
    var STATE = "~memo";
    var NO_ISSUES = [];
    function isRef(value) {
      return value !== null && typeof value == "object";
    }
    function cloneIssues(issues) {
      return issues.map((iss) => iss.path ? { ...iss, path: iss.path.slice() } : { ...iss });
    }
    var recursive = /* @__PURE__ */ new WeakMap();
    var NONE = 0;
    var ASSUMED = 1;
    var PROVEN = 2;
    function isRecursive(inst, stack, resolve) {
      let cached2 = recursive.get(inst);
      if (cached2 !== void 0) return cached2 ? PROVEN : NONE;
      if (stack.has(inst)) return PROVEN;
      stack.add(inst);
      let result = NONE, check = (child) => {
        if (result !== PROVEN && child?._zod) {
          let answer = isRecursive(child, stack, resolve);
          answer > result && (result = answer);
        }
      }, shape = (sh, spread) => {
        let answer = NONE;
        for (let key of Reflect.ownKeys(sh)) {
          let desc = Object.getOwnPropertyDescriptor(sh, key);
          if (spread && !desc.enumerable) continue;
          let child = desc.get ? ASSUMED : desc.value?._zod ? isRecursive(desc.value, stack, resolve) : NONE;
          child > answer && (answer = child);
        }
        return answer;
      }, merge2 = (answer) => {
        answer > result && (result = answer);
      }, def = inst._zod.def, kind = def.type;
      switch (kind) {
        case "object": {
          let raw = rawShape(def);
          merge2(raw ? shape(raw, true) : ASSUMED), check(def.catchall);
          break;
        }
        case "array":
          check(def.element);
          break;
        case "tuple":
          for (let el of def.items) check(el);
          check(def.rest);
          break;
        case "record":
        case "map":
          check(def.keyType), check(def.valueType);
          break;
        case "set":
          check(def.valueType);
          break;
        case "union":
          for (let el of def.options) check(el);
          break;
        case "intersection":
          check(def.left), check(def.right);
          break;
        case "optional":
        case "nullable":
        case "default":
        case "prefault":
        case "catch":
        case "readonly":
        case "nonoptional":
        case "promise":
        case "success":
          check(def.innerType);
          break;
        case "pipe":
          check(def.in), check(def.out);
          break;
        case "function":
          check(def.input), check(def.output);
          break;
        case "lazy": {
          let inner = def._cachedInner ?? (resolve ? inst._zod.innerType : void 0);
          merge2(inner ? isRecursive(inner, stack, false) : ASSUMED);
          break;
        }
        case "template_literal":
        case "string":
        case "number":
        case "int":
        case "boolean":
        case "bigint":
        case "symbol":
        case "undefined":
        case "null":
        case "void":
        case "never":
        case "any":
        case "unknown":
        case "date":
        case "nan":
        case "enum":
        case "literal":
        case "file":
        case "transform":
        case "custom":
          break;
        default:
          for (let key in def) {
            let desc = Object.getOwnPropertyDescriptor(def, key);
            if (!desc || desc.get) continue;
            let value = desc.value;
            if (!(!value || typeof value != "object")) {
              if (value._zod) check(value);
              else if (Array.isArray(value)) for (let el of value) check(el);
            }
          }
      }
      return stack.delete(inst), settle(inst, result);
    }
    function settle(inst, answer) {
      return answer !== ASSUMED && recursive.set(inst, answer === PROVEN), answer;
    }
    function bucketFor(state, inst) {
      let bucket = state.buckets.get(inst);
      return bucket || (bucket = /* @__PURE__ */ new WeakMap(), state.buckets.set(inst, bucket)), bucket;
    }
    var handoff;
    var open = [];
    var memo = { alloc(_inst, payload, empty) {
      let bucket = handoff;
      if (!bucket) return empty;
      handoff = void 0;
      let entry = { value: empty, issues: null };
      return bucket.set(payload.value, entry), open.push(entry), empty;
    }, guard(inst) {
      var _a3;
      (_a3 = inst._zod).deferred ?? (_a3.deferred = []), inst._zod.deferred.push(() => {
        let base = inst._zod.parse, wrapped = (payload, ctx) => {
          if (ctx.direction !== "backward" && isBackEdge(ctx, payload.value)) throw new $ZodCyclicError();
          return base(payload, ctx);
        };
        inst._zod.parse = wrapped, inst._zod.run === base && (inst._zod.run = wrapped);
      });
    }, attach(inst) {
      var _a3;
      let isRecursiveInst, rechecked = false, lastCtx, lastBucket;
      (_a3 = inst._zod).deferred ?? (_a3.deferred = []), inst._zod.deferred.push(() => {
        let base = inst._zod.parse, wrapped = (payload, ctx) => {
          if (isRecursiveInst === void 0) {
            let walked = isRecursive(inst, /* @__PURE__ */ new Set(), false);
            if (walked === NONE) return inst._zod.parse = base, inst._zod.run === wrapped && (inst._zod.run = base), base(payload, ctx);
            walked === PROVEN || rechecked ? isRecursiveInst = true : rechecked = true;
          }
          let input = payload.value;
          if (!isRef(input)) return base(payload, ctx);
          let state = ctx[STATE];
          state || (state = { buckets: /* @__PURE__ */ new WeakMap(), backEdges: void 0 }, ctx[STATE] = state);
          let bucket;
          lastCtx === ctx ? bucket = lastBucket : (bucket = bucketFor(state, inst), lastCtx = ctx, lastBucket = bucket);
          let hit = bucket.get(input);
          if (hit) return payload.value = hit.value, hit.issues ? hit.issues.length && payload.issues.push(...cloneIssues(hit.issues)) : (payload.memo = true, state.backEdges ?? (state.backEdges = /* @__PURE__ */ new WeakSet()), state.backEdges.add(hit.value)), payload;
          handoff = bucket;
          let depth = open.length, result = base(payload, ctx);
          handoff = void 0;
          let entry = open.length > depth ? open.pop() : void 0;
          return result instanceof Promise ? result.then((r) => (entry && (entry.issues = r.issues.length ? cloneIssues(r.issues) : NO_ISSUES), r)) : (entry && (entry.issues = result.issues.length ? cloneIssues(result.issues) : NO_ISSUES), result);
        };
        inst._zod.parse = wrapped, inst._zod.run === base && (inst._zod.run = wrapped);
      });
    } };
    function memoizer() {
      return memo;
    }
    function isBackEdge(ctx, value) {
      let backEdges = ctx[STATE]?.backEdges;
      return backEdges !== void 0 && isRef(value) && backEdges.has(value);
    }
    var error = () => {
      let Sizable = { string: { unit: "characters", verb: "to have" }, file: { unit: "bytes", verb: "to have" }, array: { unit: "items", verb: "to have" }, set: { unit: "items", verb: "to have" }, map: { unit: "entries", verb: "to have" } };
      function getSizing(origin) {
        return Sizable[origin] ?? null;
      }
      let FormatDictionary = { regex: "input", email: "email address", url: "URL", emoji: "emoji", uuid: "UUID", uuidv4: "UUIDv4", uuidv6: "UUIDv6", nanoid: "nanoid", guid: "GUID", cuid: "cuid", cuid2: "cuid2", ulid: "ULID", xid: "XID", ksuid: "KSUID", datetime: "ISO datetime", date: "ISO date", time: "ISO time", duration: "ISO duration", ipv4: "IPv4 address", ipv6: "IPv6 address", mac: "MAC address", cidrv4: "IPv4 range", cidrv6: "IPv6 range", base64: "base64-encoded string", base64url: "base64url-encoded string", json_string: "JSON string", e164: "E.164 number", currency_code: "currency code", credit_card: "credit card number", iban: "IBAN", jwt: "JWT", template_literal: "input" }, TypeDictionary = { nan: "NaN" };
      function getTypeName(type, input) {
        return type === "number" && typeof input == "number" && !Number.isFinite(input) ? String(input) : TypeDictionary[type] ?? type;
      }
      return (issue2) => {
        switch (issue2.code) {
          case "invalid_type": {
            let expected = getTypeName(issue2.expected), receivedType = parsedType(issue2.input), received = getTypeName(receivedType, issue2.input);
            return `Invalid input: expected ${expected}, received ${received}`;
          }
          case "invalid_value":
            return issue2.values.length === 1 ? `Invalid input: expected ${stringifyPrimitive(issue2.values[0])}` : `Invalid option: expected one of ${joinValues(issue2.values, "|")}`;
          case "too_big": {
            let adj = issue2.exact ? "exactly " : issue2.inclusive ? "<=" : "<", sizing = getSizing(issue2.origin);
            return sizing ? `Too big: expected ${issue2.origin ?? "value"} to have ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elements"}` : `Too big: expected ${issue2.origin ?? "value"} to be ${adj}${issue2.maximum.toString()}`;
          }
          case "too_small": {
            let adj = issue2.exact ? "exactly " : issue2.inclusive ? ">=" : ">", sizing = getSizing(issue2.origin);
            return sizing ? `Too small: expected ${issue2.origin} to have ${adj}${issue2.minimum.toString()} ${sizing.unit}` : `Too small: expected ${issue2.origin} to be ${adj}${issue2.minimum.toString()}`;
          }
          case "invalid_format": {
            let _issue = issue2;
            return _issue.format === "starts_with" ? `Invalid string: must start with "${_issue.prefix}"` : _issue.format === "ends_with" ? `Invalid string: must end with "${_issue.suffix}"` : _issue.format === "includes" ? `Invalid string: must include "${_issue.includes}"` : _issue.format === "regex" ? `Invalid string: must match pattern ${_issue.pattern}` : `Invalid ${FormatDictionary[_issue.format] ?? issue2.format}`;
          }
          case "not_multiple_of":
            return `Invalid number: must be a multiple of ${issue2.divisor}`;
          case "unrecognized_keys":
            return `Unrecognized key${issue2.keys.length > 1 ? "s" : ""}: ${joinValues(issue2.keys, ", ")}`;
          case "invalid_key":
            return `Invalid key in ${issue2.origin}`;
          case "invalid_union":
            return issue2.options && Array.isArray(issue2.options) && issue2.options.length > 0 ? `Invalid discriminator value. Expected ${issue2.options.map((o) => `'${o}'`).join(" | ")}` : issue2.inclusive === false ? "Invalid input: more than one option matched" : "Invalid input";
          case "invalid_element":
            return `Invalid value in ${issue2.origin}`;
          default:
            return "Invalid input";
        }
      };
    };
    function en_default() {
      return { localeError: error() };
    }
    var _a2;
    var $ZodRegistry = class {
      constructor() {
        this._map = /* @__PURE__ */ new WeakMap(), this._idmap = /* @__PURE__ */ new Map();
      }
      add(schema, ..._meta) {
        let meta2 = _meta[0];
        return this._map.set(schema, meta2), meta2 && typeof meta2 == "object" && "id" in meta2 && this._idmap.set(meta2.id, schema), this;
      }
      clear() {
        return this._map = /* @__PURE__ */ new WeakMap(), this._idmap = /* @__PURE__ */ new Map(), this;
      }
      remove(schema) {
        let meta2 = this._map.get(schema);
        return meta2 && typeof meta2 == "object" && "id" in meta2 && this._idmap.delete(meta2.id), this._map.delete(schema), this;
      }
      get(schema) {
        let p = schema._zod.parent;
        if (p) {
          let pm = { ...this.get(p) ?? {} };
          delete pm.id;
          let f = { ...pm, ...this._map.get(schema) };
          return Object.keys(f).length ? f : void 0;
        }
        return this._map.get(schema);
      }
      has(schema) {
        return this._map.has(schema);
      }
    };
    function registry() {
      return new $ZodRegistry();
    }
    (_a2 = globalThis).__zod_globalRegistry ?? (_a2.__zod_globalRegistry = registry());
    var globalRegistry = globalThis.__zod_globalRegistry;
    function snapshotChecks(def) {
      return def.checks && (def.checks = [...def.checks]), def;
    }
    function _string(Class2, params) {
      return new Class2(snapshotChecks({ type: "string", ...normalizeParams(params) }));
    }
    function _email(Class2, params) {
      return new Class2({ type: "string", format: "email", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _guid(Class2, params) {
      return new Class2({ type: "string", format: "guid", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _uuid(Class2, params) {
      return new Class2({ type: "string", format: "uuid", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _uuidv4(Class2, params) {
      return new Class2({ type: "string", format: "uuid", check: "string_format", abort: false, version: "v4", ...normalizeParams(params) });
    }
    function _uuidv6(Class2, params) {
      return new Class2({ type: "string", format: "uuid", check: "string_format", abort: false, version: "v6", ...normalizeParams(params) });
    }
    function _uuidv7(Class2, params) {
      return new Class2({ type: "string", format: "uuid", check: "string_format", abort: false, version: "v7", ...normalizeParams(params) });
    }
    function _url(Class2, params) {
      return new Class2({ type: "string", format: "url", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _emoji2(Class2, params) {
      return new Class2({ type: "string", format: "emoji", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _nanoid(Class2, params) {
      return new Class2({ type: "string", format: "nanoid", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _cuid(Class2, params) {
      return new Class2({ type: "string", format: "cuid", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _cuid2(Class2, params) {
      return new Class2({ type: "string", format: "cuid2", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _ulid(Class2, params) {
      return new Class2({ type: "string", format: "ulid", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _xid(Class2, params) {
      return new Class2({ type: "string", format: "xid", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _ksuid(Class2, params) {
      return new Class2({ type: "string", format: "ksuid", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _ipv4(Class2, params) {
      return new Class2({ type: "string", format: "ipv4", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _ipv6(Class2, params) {
      return new Class2({ type: "string", format: "ipv6", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _cidrv4(Class2, params) {
      return new Class2({ type: "string", format: "cidrv4", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _cidrv6(Class2, params) {
      return new Class2({ type: "string", format: "cidrv6", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _base64(Class2, params) {
      return new Class2({ type: "string", format: "base64", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _base64url(Class2, params) {
      return new Class2({ type: "string", format: "base64url", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _e164(Class2, params) {
      return new Class2({ type: "string", format: "e164", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _jwt(Class2, params) {
      return new Class2({ type: "string", format: "jwt", check: "string_format", abort: false, ...normalizeParams(params) });
    }
    function _isoDateTime(Class2, params) {
      return new Class2({ type: "string", format: "datetime", check: "string_format", offset: false, local: false, precision: null, ...normalizeParams(params) });
    }
    function _isoDate(Class2, params) {
      return new Class2({ type: "string", format: "date", check: "string_format", ...normalizeParams(params) });
    }
    function _isoTime(Class2, params) {
      return new Class2({ type: "string", format: "time", check: "string_format", precision: null, ...normalizeParams(params) });
    }
    function _isoDuration(Class2, params) {
      return new Class2({ type: "string", format: "duration", check: "string_format", ...normalizeParams(params) });
    }
    function _number(Class2, params) {
      return new Class2(snapshotChecks({ type: "number", checks: [], ...normalizeParams(params) }));
    }
    function _int(Class2, params) {
      return new Class2({ type: "number", check: "number_format", abort: false, format: "safeint", ...normalizeParams(params) });
    }
    function _boolean(Class2, params) {
      return new Class2({ type: "boolean", ...normalizeParams(params) });
    }
    function _unknown(Class2) {
      return new Class2({ type: "unknown" });
    }
    function _never(Class2, params) {
      return new Class2({ type: "never", ...normalizeParams(params) });
    }
    function _lt(value, params) {
      return new $ZodCheckLessThan({ check: "less_than", ...normalizeParams(params), value, inclusive: false });
    }
    function _lte(value, params) {
      return new $ZodCheckLessThan({ check: "less_than", ...normalizeParams(params), value, inclusive: true });
    }
    function _gt(value, params) {
      return new $ZodCheckGreaterThan({ check: "greater_than", ...normalizeParams(params), value, inclusive: false });
    }
    function _gte(value, params) {
      return new $ZodCheckGreaterThan({ check: "greater_than", ...normalizeParams(params), value, inclusive: true });
    }
    function _multipleOf(value, params) {
      return new $ZodCheckMultipleOf({ check: "multiple_of", ...normalizeParams(params), value });
    }
    function _maxLength(maximum, params) {
      return new $ZodCheckMaxLength({ check: "max_length", ...normalizeParams(params), maximum });
    }
    function _minLength(minimum, params) {
      return new $ZodCheckMinLength({ check: "min_length", ...normalizeParams(params), minimum });
    }
    function _length(length, params) {
      return new $ZodCheckLengthEquals({ check: "length_equals", ...normalizeParams(params), length });
    }
    function _regex(pattern, params) {
      return new $ZodCheckRegex({ check: "string_format", format: "regex", ...normalizeParams(params), pattern });
    }
    function _lowercase(params) {
      return new $ZodCheckLowerCase({ check: "string_format", format: "lowercase", ...normalizeParams(params) });
    }
    function _uppercase(params) {
      return new $ZodCheckUpperCase({ check: "string_format", format: "uppercase", ...normalizeParams(params) });
    }
    function _includes(includes, params) {
      return new $ZodCheckIncludes({ check: "string_format", format: "includes", ...normalizeParams(params), includes });
    }
    function _startsWith(prefix, params) {
      return new $ZodCheckStartsWith({ check: "string_format", format: "starts_with", ...normalizeParams(params), prefix });
    }
    function _endsWith(suffix, params) {
      return new $ZodCheckEndsWith({ check: "string_format", format: "ends_with", ...normalizeParams(params), suffix });
    }
    function _overwrite(tx) {
      return new $ZodCheckOverwrite({ check: "overwrite", tx });
    }
    function _normalize(form) {
      return _overwrite((input) => input.normalize(form));
    }
    function _trim() {
      return _overwrite((input) => input.trim());
    }
    function _toLowerCase() {
      return _overwrite((input) => input.toLowerCase());
    }
    function _toUpperCase() {
      return _overwrite((input) => input.toUpperCase());
    }
    function _slugify() {
      return _overwrite((input) => slugify(input));
    }
    function _array(Class2, element, params) {
      return new Class2({ type: "array", element, ...normalizeParams(params) });
    }
    function _refine(Class2, fn, _params) {
      return new Class2({ type: "custom", check: "custom", fn, ...normalizeParams(_params) });
    }
    function _superRefine(fn, params) {
      let ch = _check((payload) => (payload.addIssue = (issue2) => {
        if (typeof issue2 == "string") payload.issues.push(issue(issue2, payload.value, ch._zod.def));
        else {
          let _issue = issue2;
          _issue.fatal && (_issue.continue = false), _issue.code ?? (_issue.code = "custom"), "input" in _issue || (_issue.input = payload.value), _issue.inst ?? (_issue.inst = ch), _issue.continue ?? (_issue.continue = !ch._zod.def.abort), payload.issues.push(issue(_issue));
        }
      }, fn(payload.value, payload)), params);
      return ch;
    }
    function _check(fn, params) {
      let ch = new $ZodCheck({ check: "custom", ...normalizeParams(params) });
      return ch._zod.check = fn, ch;
    }
    function assignProps(target, ...sources) {
      for (let source of sources) for (let key of Reflect.ownKeys(source)) Object.prototype.propertyIsEnumerable.call(source, key) && assignProp(target, key, source[key]);
      return target;
    }
    function initializeContext(params) {
      let target = params?.target ?? "draft-2020-12";
      return target === "draft-4" && (target = "draft-04"), target === "draft-7" && (target = "draft-07"), { processors: params.processors ?? {}, metadataRegistry: params?.metadata ?? globalRegistry, target, unrepresentable: params?.unrepresentable ?? "throw", override: params?.override ?? (() => {
      }), io: params?.io ?? "output", counter: 0, seen: /* @__PURE__ */ new Map(), sharedDefsExtractedFor: void 0, sharedEmitDoneFor: void 0, cycles: params?.cycles ?? "ref", reused: params?.reused ?? "inline", intersections: [], deferred: [], external: params?.external ?? void 0 };
    }
    function handleUnrepresentable(schema, ctx, json2, params, message) {
      let result = typeof ctx.unrepresentable == "function" ? ctx.unrepresentable({ zodSchema: schema, path: params.path, message }) : ctx.unrepresentable;
      if (result === "any") return false;
      if (result === void 0 || result === "throw") throw new Error(message);
      return Object.assign(json2, result), true;
    }
    function processSchema(schema, ctx, _params = { path: [], schemaPath: [] }) {
      var _a3;
      let def = schema._zod.def, seen = ctx.seen.get(schema);
      if (seen) return seen.count++, _params.schemaPath.includes(schema) && (seen.cycle = _params.path), seen.schema;
      let result = { schema: {}, count: 1, cycle: void 0, path: _params.path };
      ctx.seen.set(schema, result), ctx.sharedDefsExtractedFor = void 0, ctx.sharedEmitDoneFor = void 0;
      let overrideSchema = schema._zod.toJSONSchema?.();
      if (overrideSchema) result.schema = overrideSchema;
      else {
        let params = { ..._params, schemaPath: [..._params.schemaPath, schema], path: _params.path };
        if (schema._zod.processJSONSchema) schema._zod.processJSONSchema(ctx, result.schema, params);
        else {
          let _json = result.schema, processor = ctx.processors[def.type];
          if (!processor) throw new Error(`[toJSONSchema]: Non-representable type encountered: ${def.type}`);
          processor(schema, ctx, _json, params);
        }
        let parent = schema._zod.parent;
        parent && (result.ref || (result.ref = parent), processSchema(parent, ctx, params), ctx.seen.get(parent).isParent = true);
      }
      let meta2 = ctx.metadataRegistry.get(schema);
      return meta2 && assignProps(result.schema, meta2), ctx.io === "input" && isTransforming(schema) && (delete result.schema.examples, delete result.schema.default), ctx.io === "input" && "_prefault" in result.schema && ((_a3 = result.schema).default ?? (_a3.default = result.schema._prefault)), delete result.schema._prefault, ctx.seen.get(schema).schema;
    }
    function encodeJSONPointerSegment(segment) {
      return segment.replace(/~/g, "~0").replace(/\//g, "~1");
    }
    function extractDefs(ctx, schema) {
      let root = ctx.seen.get(schema);
      if (!root) throw new Error("Unprocessed schema. This is a bug in Zod.");
      if (ctx.external && ctx.sharedDefsExtractedFor === ctx.external) return;
      let idToSchema = /* @__PURE__ */ new Map();
      for (let entry of ctx.seen.entries()) {
        let id = ctx.metadataRegistry.get(entry[0])?.id;
        if (id) {
          let existing = idToSchema.get(id);
          if (existing && existing !== entry[0]) throw new Error(`Duplicate schema id "${id}" detected during JSON Schema conversion. Two different schemas cannot share the same id when converted together.`);
          idToSchema.set(id, entry[0]);
        }
      }
      let makeURI = (entry) => {
        let defsSegment = ctx.target === "draft-2020-12" ? "$defs" : "definitions";
        if (ctx.external) {
          let externalId = ctx.external.registry.get(entry[0])?.id, uriGenerator = ctx.external.uri ?? ((id2) => id2);
          if (externalId) return { ref: uriGenerator(externalId) };
          let id = entry[1].defId ?? entry[1].schema.id ?? `schema${ctx.counter++}`;
          return entry[1].defId = id, { defId: id, ref: `${uriGenerator("__shared")}#/${defsSegment}/${encodeJSONPointerSegment(id)}` };
        }
        let uriPrefix = "#", defUriPrefix = `${uriPrefix}/${defsSegment}/`;
        if (entry[1] === root && !entry[1].schema.id) return { ref: uriPrefix };
        let defId = entry[1].schema.id ?? `__schema${ctx.counter++}`;
        return { defId, ref: defUriPrefix + encodeJSONPointerSegment(defId) };
      }, extractToDef = (entry) => {
        if (entry[1].schema.$ref) return;
        let seen = entry[1], { ref, defId } = makeURI(entry);
        seen.def = { ...seen.schema }, defId && (seen.defId = defId);
        let schema2 = seen.schema;
        for (let key in schema2) delete schema2[key];
        schema2.$ref = ref;
      };
      if (ctx.cycles === "throw") for (let entry of ctx.seen.entries()) {
        let seen = entry[1];
        if (seen.cycle) throw new Error(`Cycle detected: #/${seen.cycle?.join("/")}/<root>

Set the \`cycles\` parameter to \`"ref"\` to resolve cyclical schemas with defs.`);
      }
      for (let entry of ctx.seen.entries()) {
        let seen = entry[1];
        if (schema === entry[0]) {
          extractToDef(entry);
          continue;
        }
        if (ctx.external) {
          let ext = ctx.external.registry.get(entry[0])?.id;
          if (schema !== entry[0] && ext) {
            extractToDef(entry);
            continue;
          }
        }
        if (ctx.metadataRegistry.get(entry[0])?.id) {
          extractToDef(entry);
          continue;
        }
        if (seen.cycle) {
          extractToDef(entry);
          continue;
        }
        seen.count > 1 && ctx.reused === "ref" && extractToDef(entry);
      }
      ctx.external && (ctx.sharedDefsExtractedFor = ctx.external);
    }
    function compactTypeUnion(schema) {
      let options = schema.anyOf;
      if (!Array.isArray(options) || options.length === 0 || schema.type !== void 0) return;
      let types = [];
      for (let option of options) {
        if (!option || typeof option != "object") return;
        compactTypeUnion(option);
        let keys = Object.keys(option);
        if (keys.length !== 1 || keys[0] !== "type") return;
        let type = option.type;
        for (let member of Array.isArray(type) ? type : [type]) {
          if (typeof member != "string") return;
          types.includes(member) || types.push(member);
        }
      }
      delete schema.anyOf, schema.type = types.length === 1 ? types[0] : types;
    }
    var FOLDABLE_KEYS = /* @__PURE__ */ new Set(["type", "properties", "required", "additionalProperties"]);
    var UNION_KEYS = ["oneOf", "anyOf"];
    function undeclaredConstraint(member) {
      let extra = member.additionalProperties;
      return extra === void 0 || extra === false || typeof extra != "object" || extra === null ? null : Object.keys(extra).length ? extra : null;
    }
    function foldObjects(members2) {
      let objects = [];
      for (let member of members2) {
        if (typeof member != "object" || member.type !== "object") return null;
        for (let key in member) if (!FOLDABLE_KEYS.has(key)) return null;
        objects.push(member);
      }
      let properties = {}, required2 = /* @__PURE__ */ new Set();
      for (let object2 of objects) {
        for (let key in object2.properties) {
          if (Object.prototype.hasOwnProperty.call(properties, key)) continue;
          let parts = [];
          for (let other of objects) {
            let part = other.properties?.[key] ?? undeclaredConstraint(other);
            part != null && (parts.some((seen) => JSON.stringify(seen) === JSON.stringify(part)) || parts.push(part));
          }
          let merged = parts.length === 1 ? parts[0] : foldObjects(parts) ?? { allOf: parts };
          assignProp(properties, key, merged);
        }
        for (let key of object2.required ?? []) required2.add(key);
      }
      let folded = { type: "object", properties };
      if (required2.size && (folded.required = [...required2]), objects.every((object2) => object2.additionalProperties === false)) folded.additionalProperties = false;
      else {
        let constraints = [];
        for (let object2 of objects) {
          let constraint = undeclaredConstraint(object2);
          constraint && !constraints.some((seen) => JSON.stringify(seen) === JSON.stringify(constraint)) && constraints.push(constraint);
        }
        constraints.length === 1 ? folded.additionalProperties = constraints[0] : constraints.length > 1 && (folded.additionalProperties = { allOf: constraints });
      }
      return folded;
    }
    function foldIntersection(json2) {
      let allOf = json2.allOf;
      if (!Array.isArray(allOf) || allOf.length < 2) return;
      for (let key of FOLDABLE_KEYS) if (key in json2) return;
      let unions = allOf.filter((m) => UNION_KEYS.some((k) => Array.isArray(m[k]))), folded = null;
      if (!unions.length) folded = foldObjects(allOf);
      else {
        let union2 = unions[0], keyword = UNION_KEYS.find((k) => Array.isArray(union2[k]));
        if (Object.keys(union2).length !== 1) return;
        let rest = allOf.filter((m) => m !== union2), branches = union2[keyword].map((branch) => foldObjects([...rest, branch]));
        if (branches.some((b) => !b)) return;
        folded = { [keyword]: branches };
      }
      folded && (delete json2.allOf, assignProps(json2, folded));
    }
    function finalize(ctx, schema) {
      let root = ctx.seen.get(schema);
      if (!root) throw new Error("Unprocessed schema. This is a bug in Zod.");
      let flattenRef = (zodSchema) => {
        let seen = ctx.seen.get(zodSchema);
        if (seen.ref === null) return;
        let schema2 = seen.def ?? seen.schema, _cached = { ...schema2 }, ref = seen.ref;
        if (seen.ref = null, ref) {
          flattenRef(ref);
          let refSeen = ctx.seen.get(ref), refSchema = refSeen.schema;
          if (refSchema.$ref && (ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0") ? (schema2.allOf = schema2.allOf ?? [], schema2.allOf.push(refSchema)) : assignProps(schema2, refSchema), assignProps(schema2, _cached), zodSchema._zod.parent === ref) for (let key in schema2) key === "$ref" || key === "allOf" || key in _cached || delete schema2[key];
          if (refSchema.$ref && refSeen.def) for (let key in schema2) key === "$ref" || key === "allOf" || key in refSeen.def && JSON.stringify(schema2[key]) === JSON.stringify(refSeen.def[key]) && delete schema2[key];
        }
        let parent = zodSchema._zod.parent;
        if (parent && parent !== ref) {
          flattenRef(parent);
          let parentSeen = ctx.seen.get(parent);
          if (parentSeen?.schema.$ref && (schema2.$ref = parentSeen.schema.$ref, parentSeen.def)) for (let key in schema2) key === "$ref" || key === "allOf" || key in parentSeen.def && JSON.stringify(schema2[key]) === JSON.stringify(parentSeen.def[key]) && delete schema2[key];
        }
        ctx.override({ zodSchema, jsonSchema: schema2, path: seen.path ?? [] });
      };
      if (!ctx.external || ctx.sharedEmitDoneFor !== ctx.external) {
        for (let entry of [...ctx.seen.entries()].reverse()) flattenRef(entry[0]);
        if (ctx.target !== "openapi-3.0") for (let entry of ctx.seen.entries()) compactTypeUnion(entry[1].def ?? entry[1].schema);
        for (let rewrite2 of ctx.deferred) rewrite2();
        if (ctx.intersections.length) {
          let carriers = /* @__PURE__ */ new Map();
          for (let seen of ctx.seen.values()) for (let json2 of [seen.schema, seen.def]) {
            let allOf = json2?.allOf;
            if (!Array.isArray(allOf)) continue;
            let existing = carriers.get(allOf);
            existing ? existing.push(json2) : carriers.set(allOf, [json2]);
          }
          for (let allOf of ctx.intersections) for (let json2 of carriers.get(allOf) ?? []) foldIntersection(json2);
        }
      }
      let result = {};
      if (ctx.target === "draft-2020-12" ? result.$schema = "https://json-schema.org/draft/2020-12/schema" : ctx.target === "draft-07" ? result.$schema = "http://json-schema.org/draft-07/schema#" : ctx.target === "draft-04" ? result.$schema = "http://json-schema.org/draft-04/schema#" : ctx.target, ctx.external?.uri) {
        let id = ctx.external.registry.get(schema)?.id;
        if (!id) throw new Error("Schema is missing an `id` property");
        result.$id = ctx.external.uri(id);
      }
      assignProps(result, root.defId ? root.schema : root.def ?? root.schema);
      let rootMetaId = ctx.metadataRegistry.get(schema)?.id;
      rootMetaId !== void 0 && result.id === rootMetaId && delete result.id;
      let defs = ctx.external?.defs ?? {};
      if (!ctx.external || ctx.sharedEmitDoneFor !== ctx.external) for (let entry of ctx.seen.entries()) {
        let seen = entry[1];
        seen.def && seen.defId && (seen.def.id === seen.defId && delete seen.def.id, assignProp(defs, seen.defId, seen.def));
      }
      ctx.external && (ctx.sharedEmitDoneFor = ctx.external), ctx.external || Object.keys(defs).length > 0 && (ctx.target === "draft-2020-12" ? result.$defs = defs : result.definitions = defs);
      try {
        let finalized = JSON.parse(JSON.stringify(result));
        return Object.defineProperty(finalized, "~standard", { value: { ...schema["~standard"], jsonSchema: { input: createStandardJSONSchemaMethod(schema, "input", ctx.processors), output: createStandardJSONSchemaMethod(schema, "output", ctx.processors) } }, enumerable: false, writable: false }), finalized;
      } catch {
        throw new Error("Error converting schema to JSON.");
      }
    }
    function isTransforming(_schema, _ctx) {
      let ctx = _ctx ?? { seen: /* @__PURE__ */ new Set() };
      if (ctx.seen.has(_schema)) return false;
      ctx.seen.add(_schema);
      let def = _schema._zod.def;
      if (def.type === "transform") return true;
      if (def.type === "array") return isTransforming(def.element, ctx);
      if (def.type === "set") return isTransforming(def.valueType, ctx);
      if (def.type === "lazy") return isTransforming(def.getter(), ctx);
      if (def.type === "promise" || def.type === "optional" || def.type === "nonoptional" || def.type === "nullable" || def.type === "readonly" || def.type === "default" || def.type === "prefault" || def.type === "catch") return isTransforming(def.innerType, ctx);
      if (def.type === "intersection") return isTransforming(def.left, ctx) || isTransforming(def.right, ctx);
      if (def.type === "record" || def.type === "map") return isTransforming(def.keyType, ctx) || isTransforming(def.valueType, ctx);
      if (def.type === "pipe") return _schema._zod.traits.has("$ZodCodec") ? true : isTransforming(def.in, ctx) || isTransforming(def.out, ctx);
      if (def.type === "object") {
        for (let key in def.shape) if (isTransforming(def.shape[key], ctx)) return true;
        return false;
      }
      if (def.type === "union") {
        for (let option of def.options) if (isTransforming(option, ctx)) return true;
        return false;
      }
      if (def.type === "tuple") {
        for (let item of def.items) if (isTransforming(item, ctx)) return true;
        return !!(def.rest && isTransforming(def.rest, ctx));
      }
      return false;
    }
    var createToJSONSchemaMethod = (schema, processors = {}) => (params) => {
      let ctx = initializeContext({ ...params, processors });
      return processSchema(schema, ctx), extractDefs(ctx, schema), finalize(ctx, schema);
    };
    var createStandardJSONSchemaMethod = (schema, io, processors = {}) => (params) => {
      let { libraryOptions, target } = params ?? {}, ctx = initializeContext({ ...libraryOptions ?? {}, target, io, processors });
      return processSchema(schema, ctx), extractDefs(ctx, schema), finalize(ctx, schema);
    };
    var narrowMin = (agg, key, value) => {
      (agg[key] === void 0 || value > agg[key]) && (agg[key] = value);
    };
    var narrowMax = (agg, key, value) => {
      (agg[key] === void 0 || value < agg[key]) && (agg[key] = value);
    };
    var narrowBoth = (agg, value) => {
      narrowMin(agg, "minimum", value), narrowMax(agg, "maximum", value);
    };
    var addDivisor = (agg, value) => {
      agg.multipleOf ?? (agg.multipleOf = []), agg.multipleOf.includes(value) || agg.multipleOf.push(value);
    };
    var addPattern = (agg, pattern) => {
      agg.patterns ?? (agg.patterns = /* @__PURE__ */ new Set()), agg.patterns.add(pattern);
    };
    var intersectMime = (agg, mime) => {
      agg.mime = agg.mime ? agg.mime.filter((m) => mime.includes(m)) : [...mime];
    };
    var setFormat = (agg, format) => {
      agg.format = format, format.includes("int") && (agg.isInt = true);
    };
    var minContributor = (agg, def) => narrowMin(agg, "minimum", def.minimum);
    var maxContributor = (agg, def) => narrowMax(agg, "maximum", def.maximum);
    var formatContributor = (ranges) => (agg, def) => {
      setFormat(agg, def.format);
      let [minimum, maximum] = ranges[def.format];
      narrowMin(agg, "minimum", minimum), narrowMax(agg, "maximum", maximum);
    };
    var contributors = { greater_than: (agg, def) => narrowMin(agg, def.inclusive ? "minimum" : "exclusiveMinimum", def.value), less_than: (agg, def) => narrowMax(agg, def.inclusive ? "maximum" : "exclusiveMaximum", def.value), multiple_of: (agg, def) => addDivisor(agg, def.value), number_format: formatContributor(NUMBER_FORMAT_RANGES), bigint_format: formatContributor(BIGINT_FORMAT_RANGES), min_length: minContributor, max_length: maxContributor, length_equals: (agg, def) => narrowBoth(agg, def.length), min_size: minContributor, max_size: maxContributor, size_equals: (agg, def) => narrowBoth(agg, def.size), string_format: (agg, def) => {
      setFormat(agg, def.format), def.pattern && addPattern(agg, def.pattern), (def.format === "base64" || def.format === "base64url") && (agg.contentEncoding = def.format), (def.local || def.precision === -1) && (agg.laxFormat = true);
    }, mime_type: (agg, def) => intersectMime(agg, def.mime) };
    function aggregateChecks(schema) {
      let agg = {}, def = schema._zod.def, list = schema._zod.traits.has("$ZodCheck") ? [schema, ...def.checks ?? []] : def.checks ?? [];
      for (let ch of list) contributors[ch._zod.def.check]?.(agg, ch._zod.def);
      let bag = schema._zod.bag;
      bag.minimum !== void 0 && narrowMin(agg, "minimum", bag.minimum), bag.exclusiveMinimum !== void 0 && narrowMin(agg, "exclusiveMinimum", bag.exclusiveMinimum), bag.maximum !== void 0 && narrowMax(agg, "maximum", bag.maximum), bag.exclusiveMaximum !== void 0 && narrowMax(agg, "exclusiveMaximum", bag.exclusiveMaximum), bag.multipleOf !== void 0 && addDivisor(agg, bag.multipleOf), bag.format !== void 0 && (agg.format ?? (agg.format = bag.format), bag.format.includes("int") && (agg.isInt = true)), bag.mime && intersectMime(agg, bag.mime);
      for (let pattern of bag.patterns ?? []) addPattern(agg, pattern);
      return agg;
    }
    var formatMap = { guid: "uuid", url: "uri", datetime: "date-time", json_string: "json-string", regex: "" };
    var exactPatterns = /* @__PURE__ */ new Map([[base64Charset, base64], [base64urlCharset, base64url]]);
    var exactPattern = (p) => exactPatterns.get(p) ?? p;
    var stringProcessor = (schema, ctx, _json, _params) => {
      let json2 = _json;
      json2.type = "string";
      let { minimum, maximum, format, patterns, contentEncoding, laxFormat } = aggregateChecks(schema);
      if (typeof minimum == "number" && (json2.minLength = minimum), typeof maximum == "number" && (json2.maxLength = maximum), format && (json2.format = formatMap[format] ?? format, json2.format === "" && delete json2.format, (format === "time" || laxFormat) && delete json2.format), contentEncoding && (json2.contentEncoding = contentEncoding), patterns && patterns.size > 0) {
        let patternList = [...patterns].map(exactPattern);
        patternList.length === 1 ? json2.pattern = patternList[0].source : patternList.length > 1 && (json2.allOf = [...patternList.map((regex) => ({ ...ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0" ? { type: "string" } : {}, pattern: regex.source }))]);
      }
    };
    var numberProcessor = (schema, ctx, _json, params) => {
      let json2 = _json, { minimum, maximum, multipleOf, exclusiveMaximum, exclusiveMinimum, isInt } = aggregateChecks(schema);
      json2.type = isInt ? "integer" : "number";
      let exMin = typeof exclusiveMinimum == "number" && exclusiveMinimum >= (minimum ?? Number.NEGATIVE_INFINITY), exMax = typeof exclusiveMaximum == "number" && exclusiveMaximum <= (maximum ?? Number.POSITIVE_INFINITY), legacy = ctx.target === "draft-04" || ctx.target === "openapi-3.0";
      if (exMin ? legacy ? (json2.minimum = exclusiveMinimum, json2.exclusiveMinimum = true) : json2.exclusiveMinimum = exclusiveMinimum : typeof minimum == "number" && (json2.minimum = minimum), exMax ? legacy ? (json2.maximum = exclusiveMaximum, json2.exclusiveMaximum = true) : json2.exclusiveMaximum = exclusiveMaximum : typeof maximum == "number" && (json2.maximum = maximum), multipleOf) {
        let divisors = /* @__PURE__ */ new Set();
        for (let divisor of multipleOf) Number.isFinite(divisor) && divisor !== 0 ? divisors.add(Math.abs(divisor)) : handleUnrepresentable(schema, ctx, json2, params, `A multipleOf divisor of ${divisor} cannot be represented in JSON Schema`);
        let [first, ...rest] = divisors;
        first !== void 0 && (json2.multipleOf = first), rest.length && (json2.allOf = [...json2.allOf ?? [], ...rest.map((m) => ({ multipleOf: m }))]);
      }
    };
    var booleanProcessor = (_schema, _ctx, json2, _params) => {
      json2.type = "boolean";
    };
    var neverProcessor = (_schema, _ctx, json2, _params) => {
      json2.not = {};
    };
    var unknownProcessor = (_schema, _ctx, _json, _params) => {
    };
    var enumProcessor = (schema, _ctx, json2, _params) => {
      let def = schema._zod.def, values = getEnumValues(def.entries);
      if (values.length === 0) {
        json2.not = {};
        return;
      }
      values.every((v) => typeof v == "number") && (json2.type = "number"), values.every((v) => typeof v == "string") && (json2.type = "string"), json2.enum = values;
    };
    var literalProcessor = (schema, ctx, json2, params) => {
      let def = schema._zod.def;
      if (def.values.length === 0) {
        json2.not = {};
        return;
      }
      let vals = [];
      for (let val of def.values) if (val === void 0) {
        if (handleUnrepresentable(schema, ctx, json2, params, "Literal `undefined` cannot be represented in JSON Schema")) return;
      } else if (typeof val == "bigint") {
        if (handleUnrepresentable(schema, ctx, json2, params, "BigInt literals cannot be represented in JSON Schema")) return;
        vals.push(Number(val));
      } else vals.push(val);
      if (vals.length !== 0) if (vals.length === 1) {
        let val = vals[0];
        json2.type = val === null ? "null" : typeof val, ctx.target === "draft-04" || ctx.target === "openapi-3.0" ? json2.enum = [val] : json2.const = val;
      } else vals.every((v) => typeof v == "number") && (json2.type = "number"), vals.every((v) => typeof v == "string") && (json2.type = "string"), vals.every((v) => typeof v == "boolean") && (json2.type = "boolean"), vals.every((v) => v === null) && (json2.type = "null"), json2.enum = vals;
    };
    var customProcessor = (schema, ctx, json2, params) => {
      handleUnrepresentable(schema, ctx, json2, params, "Custom types cannot be represented in JSON Schema");
    };
    var transformProcessor = (schema, ctx, json2, params) => {
      handleUnrepresentable(schema, ctx, json2, params, "Transforms cannot be represented in JSON Schema");
    };
    var arrayProcessor = (schema, ctx, _json, params) => {
      let json2 = _json, def = schema._zod.def, { minimum, maximum } = aggregateChecks(schema);
      typeof minimum == "number" && (json2.minItems = minimum), typeof maximum == "number" && (json2.maxItems = maximum), json2.type = "array", json2.items = processSchema(def.element, ctx, { ...params, path: [...params.path, "items"] });
    };
    function inputOptin(schema) {
      let def = schema._zod.def;
      return def.type === "pipe" && def.in._zod.traits.has("$ZodTransform") ? inputOptin(def.out) : def.type === "catch" ? inputOptin(def.innerType) : schema._zod.optin;
    }
    var objectProcessor = (schema, ctx, _json, params) => {
      let json2 = _json, def = schema._zod.def, shape = def.shape;
      if (Object.getOwnPropertySymbols(shape).length && handleUnrepresentable(schema, ctx, json2, params, "Symbol keys cannot be represented in JSON Schema")) return;
      json2.type = "object", json2.properties = {};
      for (let key in shape) assignProp(json2.properties, key, processSchema(shape[key], ctx, { ...params, path: [...params.path, "properties", key] }));
      let requiredKeys = [];
      for (let key of Object.keys(shape)) {
        let field = def.shape[key];
        (ctx.io === "input" ? inputOptin(field) === void 0 : field._zod.optout === void 0) && requiredKeys.push(key);
      }
      requiredKeys.length > 0 && (json2.required = requiredKeys), def.catchall?._zod.def.type === "never" ? json2.additionalProperties = false : def.catchall ? def.catchall && (json2.additionalProperties = processSchema(def.catchall, ctx, { ...params, path: [...params.path, "additionalProperties"] })) : ctx.io === "output" && (json2.additionalProperties = false);
    };
    var unionProcessor = (schema, ctx, json2, params) => {
      let def = schema._zod.def, isExclusive = def.inclusive === false, options = def.options.map((x, i) => processSchema(x, ctx, { ...params, path: [...params.path, isExclusive ? "oneOf" : "anyOf", i] }));
      isExclusive ? json2.oneOf = options : json2.anyOf = options;
    };
    var intersectionProcessor = (schema, ctx, json2, params) => {
      let def = schema._zod.def, a = processSchema(def.left, ctx, { ...params, path: [...params.path, "allOf", 0] }), b = processSchema(def.right, ctx, { ...params, path: [...params.path, "allOf", 1] }), isSimpleIntersection = (val) => "allOf" in val && Object.keys(val).length === 1, allOf = [...isSimpleIntersection(a) ? a.allOf : [a], ...isSimpleIntersection(b) ? b.allOf : [b]];
      json2.allOf = allOf, ctx.intersections.push(allOf);
    };
    var nullableProcessor = (schema, ctx, json2, params) => {
      let def = schema._zod.def, inner = processSchema(def.innerType, ctx, params), seen = ctx.seen.get(schema);
      ctx.target === "openapi-3.0" ? (seen.ref = def.innerType, json2.nullable = true) : json2.anyOf = [inner, { type: "null" }];
    };
    var nonoptionalProcessor = (schema, ctx, _json, params) => {
      let def = schema._zod.def;
      processSchema(def.innerType, ctx, params);
      let seen = ctx.seen.get(schema);
      seen.ref = def.innerType;
    };
    var UNREPRESENTABLE_DEFAULT = Symbol();
    function serializeDefaultValue(value, schema, ctx, json2, params) {
      let unrepresentable = false, serialized = JSON.stringify(value, (_, val) => typeof val != "bigint" ? val : (unrepresentable = true, null));
      return unrepresentable ? (handleUnrepresentable(schema, ctx, json2, params, "BigInt defaults cannot be represented in JSON Schema"), UNREPRESENTABLE_DEFAULT) : JSON.parse(serialized);
    }
    var defaultProcessor = (schema, ctx, json2, params) => {
      let def = schema._zod.def;
      processSchema(def.innerType, ctx, params);
      let seen = ctx.seen.get(schema);
      seen.ref = def.innerType;
      let value = serializeDefaultValue(def.defaultValue, schema, ctx, json2, params);
      value !== UNREPRESENTABLE_DEFAULT && (json2.default = value);
    };
    var prefaultProcessor = (schema, ctx, json2, params) => {
      let def = schema._zod.def;
      processSchema(def.innerType, ctx, params);
      let seen = ctx.seen.get(schema);
      if (seen.ref = def.innerType, ctx.io !== "input") return;
      let value = serializeDefaultValue(def.defaultValue, schema, ctx, json2, params);
      value !== UNREPRESENTABLE_DEFAULT && (json2._prefault = value);
    };
    var catchProcessor = (schema, ctx, json2, params) => {
      let def = schema._zod.def;
      processSchema(def.innerType, ctx, params);
      let seen = ctx.seen.get(schema);
      seen.ref = def.innerType;
      let catchValue;
      try {
        catchValue = def.catchValue(void 0);
      } catch {
        handleUnrepresentable(schema, ctx, json2, params, "Dynamic catch values are not supported in JSON Schema");
        return;
      }
      json2.default = catchValue;
    };
    var pipeProcessor = (schema, ctx, _json, params) => {
      let def = schema._zod.def, inIsTransform = def.in._zod.traits.has("$ZodTransform"), innerType = ctx.io === "input" ? inIsTransform ? def.out : def.in : def.out;
      processSchema(innerType, ctx, params);
      let seen = ctx.seen.get(schema);
      seen.ref = innerType;
    };
    var readonlyProcessor = (schema, ctx, json2, params) => {
      let def = schema._zod.def;
      processSchema(def.innerType, ctx, params);
      let seen = ctx.seen.get(schema);
      seen.ref = def.innerType, json2.readOnly = true;
    };
    var optionalProcessor = (schema, ctx, _json, params) => {
      let def = schema._zod.def;
      processSchema(def.innerType, ctx, params);
      let seen = ctx.seen.get(schema);
      seen.ref = def.innerType;
    };
    var _installedErrorProtos = new WeakSet([Object.prototype, Error.prototype]);
    function _lazyMethod(proto, key, make) {
      Object.defineProperty(proto, key, { configurable: true, enumerable: false, get() {
        let value = make(this);
        return Object.defineProperty(this, key, { value, configurable: true, writable: true }), value;
      }, set(value) {
        Object.defineProperty(this, key, { value, configurable: true, writable: true });
      } });
    }
    var initializer2 = (inst, issues) => {
      $ZodError.init(inst, issues), inst.name = "ZodError";
      let proto = Object.getPrototypeOf(inst);
      _installedErrorProtos.has(proto) || (_installedErrorProtos.add(proto), _lazyMethod(proto, "format", (self) => (mapper) => formatError(self, mapper)), _lazyMethod(proto, "flatten", (self) => (mapper) => flattenError(self, mapper)), _lazyMethod(proto, "addIssue", (self) => (issue2) => {
        self.issues.push(issue2), self.message = JSON.stringify(self.issues, jsonStringifyReplacer, 2);
      }), _lazyMethod(proto, "addIssues", (self) => (issues2) => {
        self.issues.push(...issues2), self.message = JSON.stringify(self.issues, jsonStringifyReplacer, 2);
      }), Object.defineProperty(proto, "isEmpty", { configurable: true, enumerable: false, get() {
        return this.issues.length === 0;
      } }));
    };
    var ZodError = $constructor("ZodError", initializer2);
    var ZodRealError = $constructor("ZodError", initializer2, void 0, { Parent: Error });
    var parse = _parse(ZodRealError);
    var parseAsync = _parseAsync(ZodRealError);
    var safeParse = _safeParse(ZodRealError);
    var safeParseAsync = _safeParseAsync(ZodRealError);
    var encode = _encode(ZodRealError);
    var decode = _decode(ZodRealError);
    var encodeAsync = _encodeAsync(ZodRealError);
    var decodeAsync = _decodeAsync(ZodRealError);
    var safeEncode = _safeEncode(ZodRealError);
    var safeDecode = _safeDecode(ZodRealError);
    var safeEncodeAsync = _safeEncodeAsync(ZodRealError);
    var safeDecodeAsync = _safeDecodeAsync(ZodRealError);
    function _ensureDefaultLocale() {
      globalConfig.localeError || config(en_default());
    }
    function _ensureDefaultMemoizer() {
      globalConfig.memoizer || config({ memoizer: memoizer() });
    }
    var ZodType = $constructor("ZodType", (inst, def) => (_ensureDefaultLocale(), $ZodType.init(inst, def), inst.def = def, inst.type = def.type, inst), { check(...chks) {
      let def = this.def;
      return this.clone(util_exports.mergeDefs(def, { checks: [...def.checks ?? [], ...chks.map((ch) => typeof ch == "function" ? { _zod: { check: ch, def: { check: "custom" }, onattach: [] } } : ch)] }), { parent: true });
    }, with(...chks) {
      return this.check(...chks);
    }, clone(def, params) {
      return clone(this, def, params);
    }, brand() {
      return this;
    }, register(reg, meta2) {
      return reg.add(this, meta2), this;
    }, refine(check, params) {
      return this.check(refine(check, params));
    }, superRefine(refinement, params) {
      return this.check(superRefine(refinement, params));
    }, overwrite(fn) {
      return this.check(_overwrite(fn));
    }, optional() {
      return optional(this);
    }, exactOptional() {
      return exactOptional(this);
    }, nullable() {
      return nullable(this);
    }, nullish() {
      return optional(nullable(this));
    }, nonoptional(params) {
      return nonoptional(this, params);
    }, array() {
      return array(this);
    }, or(arg) {
      return union([this, arg]);
    }, and(arg) {
      return intersection(this, arg);
    }, transform(tx) {
      return pipe(this, transform(tx));
    }, default(d) {
      return _default(this, d);
    }, prefault(d) {
      return prefault(this, d);
    }, catch(params) {
      return _catch(this, params);
    }, pipe(target) {
      return pipe(this, target);
    }, readonly() {
      return readonly(this);
    }, describe(description) {
      let cl = this.clone();
      return globalRegistry.add(cl, { description }), cl;
    }, meta(...args) {
      if (args.length === 0) return globalRegistry.get(this);
      let cl = this.clone();
      return globalRegistry.add(cl, args[0]), cl;
    }, isOptional() {
      return this.safeParse(void 0).success;
    }, isNullable() {
      return this.safeParse(null).success;
    }, apply(fn, ...args) {
      return args.length === 0 ? fn(this) : fn(this, ...args);
    }, get "~standard"() {
      return util_exports.hide(this, "~standard", { ...standardProps(this), jsonSchema: { input: createStandardJSONSchemaMethod(this, "input"), output: createStandardJSONSchemaMethod(this, "output") } });
    }, set "~standard"(value) {
      util_exports.own(this, "~standard", value);
    }, parse: function _parse2(data, params) {
      return parse(this, data, params, { callee: _parse2 });
    }, parseAsync: async function _parseAsync2(data, params) {
      return await parseAsync(this, data, params, { callee: _parseAsync2 });
    }, safeParse(data, params) {
      return safeParse(this, data, params);
    }, async safeParseAsync(data, params) {
      return safeParseAsync(this, data, params);
    }, get spa() {
      return this?.safeParseAsync;
    }, set spa(value) {
      util_exports.own(this, "spa", value);
    }, validate(data, params) {
      return validate(this, data, params);
    }, validateAsync(data, params) {
      return validateAsync(this, data, params);
    }, encode: function _encode2(data, params) {
      return encode(this, data, params, { callee: _encode2 });
    }, decode: function _decode2(data, params) {
      return decode(this, data, params, { callee: _decode2 });
    }, encodeAsync: async function _encodeAsync2(data, params) {
      return await encodeAsync(this, data, params, { callee: _encodeAsync2 });
    }, decodeAsync: async function _decodeAsync2(data, params) {
      return await decodeAsync(this, data, params, { callee: _decodeAsync2 });
    }, safeEncode(data, params) {
      return safeEncode(this, data, params);
    }, safeDecode(data, params) {
      return safeDecode(this, data, params);
    }, async safeEncodeAsync(data, params) {
      return safeEncodeAsync(this, data, params);
    }, async safeDecodeAsync(data, params) {
      return safeDecodeAsync(this, data, params);
    }, toJSONSchema(params) {
      return createToJSONSchemaMethod(this, {})(params);
    }, get description() {
      return globalRegistry.get(this)?.description;
    }, get _def() {
      return this._zod.def;
    } });
    var _ZodString = $constructor("_ZodString", (inst, def) => {
      $ZodString.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => stringProcessor(inst, ctx, json2, params);
    }, util_exports.derived({ format: (inst) => aggregateChecks(inst).format ?? null, minLength: (inst) => aggregateChecks(inst).minimum ?? null, maxLength: (inst) => aggregateChecks(inst).maximum ?? null }, { regex(...args) {
      return this.check(_regex(...args));
    }, includes(...args) {
      return this.check(_includes(...args));
    }, startsWith(...args) {
      return this.check(_startsWith(...args));
    }, endsWith(...args) {
      return this.check(_endsWith(...args));
    }, min(...args) {
      return this.check(_minLength(...args));
    }, max(...args) {
      return this.check(_maxLength(...args));
    }, length(...args) {
      return this.check(_length(...args));
    }, nonempty(...args) {
      return this.check(_minLength(1, ...args));
    }, lowercase(params) {
      return this.check(_lowercase(params));
    }, uppercase(params) {
      return this.check(_uppercase(params));
    }, trim() {
      return this.check(_trim());
    }, normalize(...args) {
      return this.check(_normalize(...args));
    }, toLowerCase() {
      return this.check(_toLowerCase());
    }, toUpperCase() {
      return this.check(_toUpperCase());
    }, slugify() {
      return this.check(_slugify());
    } }));
    var ZodString = $constructor("ZodString", (inst, def) => {
      $ZodString.init(inst, def), _ZodString.init(inst, def);
    }, { email(params) {
      return this.check(_email(ZodEmail, params));
    }, url(params) {
      return this.check(_url(ZodURL, params));
    }, jwt(params) {
      return this.check(_jwt(ZodJWT, params));
    }, emoji(params) {
      return this.check(_emoji2(ZodEmoji, params));
    }, guid(params) {
      return this.check(_guid(ZodGUID, params));
    }, uuid(params) {
      return this.check(_uuid(ZodUUID, params));
    }, uuidv4(params) {
      return this.check(_uuidv4(ZodUUID, params));
    }, uuidv6(params) {
      return this.check(_uuidv6(ZodUUID, params));
    }, uuidv7(params) {
      return this.check(_uuidv7(ZodUUID, params));
    }, nanoid(params) {
      return this.check(_nanoid(ZodNanoID, params));
    }, cuid(params) {
      return this.check(_cuid(ZodCUID, params));
    }, cuid2(params) {
      return this.check(_cuid2(ZodCUID2, params));
    }, ulid(params) {
      return this.check(_ulid(ZodULID, params));
    }, base64(params) {
      return this.check(_base64(ZodBase64, params));
    }, base64url(params) {
      return this.check(_base64url(ZodBase64URL, params));
    }, xid(params) {
      return this.check(_xid(ZodXID, params));
    }, ksuid(params) {
      return this.check(_ksuid(ZodKSUID, params));
    }, ipv4(params) {
      return this.check(_ipv4(ZodIPv4, params));
    }, ipv6(params) {
      return this.check(_ipv6(ZodIPv6, params));
    }, cidrv4(params) {
      return this.check(_cidrv4(ZodCIDRv4, params));
    }, cidrv6(params) {
      return this.check(_cidrv6(ZodCIDRv6, params));
    }, e164(params) {
      return this.check(_e164(ZodE164, params));
    }, datetime(params) {
      return this.check(_isoDateTime(ZodISODateTime, params));
    }, date(params) {
      return this.check(_isoDate(ZodISODate, params));
    }, time(params) {
      return this.check(_isoTime(ZodISOTime, params));
    }, duration(params) {
      return this.check(_isoDuration(ZodISODuration, params));
    } });
    function string2(params) {
      return _string(ZodString, params);
    }
    var ZodStringFormat = $constructor("ZodStringFormat", (inst, def) => {
      $ZodStringFormat.init(inst, def), _ZodString.init(inst, def);
    });
    var ZodISODateTime = $constructor("ZodISODateTime", (inst, def) => {
      $ZodISODateTime.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodISODate = $constructor("ZodISODate", (inst, def) => {
      $ZodISODate.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodISOTime = $constructor("ZodISOTime", (inst, def) => {
      $ZodISOTime.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodISODuration = $constructor("ZodISODuration", (inst, def) => {
      $ZodISODuration.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodEmail = $constructor("ZodEmail", (inst, def) => {
      $ZodEmail.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodGUID = $constructor("ZodGUID", (inst, def) => {
      $ZodGUID.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodUUID = $constructor("ZodUUID", (inst, def) => {
      $ZodUUID.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodURL = $constructor("ZodURL", (inst, def) => {
      $ZodURL.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodEmoji = $constructor("ZodEmoji", (inst, def) => {
      $ZodEmoji.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodNanoID = $constructor("ZodNanoID", (inst, def) => {
      $ZodNanoID.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodCUID = $constructor("ZodCUID", (inst, def) => {
      $ZodCUID.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodCUID2 = $constructor("ZodCUID2", (inst, def) => {
      $ZodCUID2.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodULID = $constructor("ZodULID", (inst, def) => {
      $ZodULID.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodXID = $constructor("ZodXID", (inst, def) => {
      $ZodXID.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodKSUID = $constructor("ZodKSUID", (inst, def) => {
      $ZodKSUID.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodIPv4 = $constructor("ZodIPv4", (inst, def) => {
      $ZodIPv4.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodIPv6 = $constructor("ZodIPv6", (inst, def) => {
      $ZodIPv6.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodCIDRv4 = $constructor("ZodCIDRv4", (inst, def) => {
      $ZodCIDRv4.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodCIDRv6 = $constructor("ZodCIDRv6", (inst, def) => {
      $ZodCIDRv6.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodBase64 = $constructor("ZodBase64", (inst, def) => {
      $ZodBase64.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodBase64URL = $constructor("ZodBase64URL", (inst, def) => {
      $ZodBase64URL.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodE164 = $constructor("ZodE164", (inst, def) => {
      $ZodE164.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodJWT = $constructor("ZodJWT", (inst, def) => {
      $ZodJWT.init(inst, def), ZodStringFormat.init(inst, def);
    });
    var ZodNumber = $constructor("ZodNumber", (inst, def) => {
      $ZodNumber.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => numberProcessor(inst, ctx, json2, params), inst.isFinite = true;
    }, util_exports.derived({ minValue: (inst) => {
      let { minimum, exclusiveMinimum } = aggregateChecks(inst);
      return Math.max(minimum ?? Number.NEGATIVE_INFINITY, exclusiveMinimum ?? Number.NEGATIVE_INFINITY);
    }, maxValue: (inst) => {
      let { maximum, exclusiveMaximum } = aggregateChecks(inst);
      return Math.min(maximum ?? Number.POSITIVE_INFINITY, exclusiveMaximum ?? Number.POSITIVE_INFINITY);
    }, isInt: (inst) => {
      let { isInt, multipleOf } = aggregateChecks(inst);
      return !!isInt || !!multipleOf?.some(Number.isSafeInteger);
    }, format: (inst) => aggregateChecks(inst).format ?? null }, { gt(value, params) {
      return this.check(_gt(value, params));
    }, gte(value, params) {
      return this.check(_gte(value, params));
    }, min(value, params) {
      return this.check(_gte(value, params));
    }, lt(value, params) {
      return this.check(_lt(value, params));
    }, lte(value, params) {
      return this.check(_lte(value, params));
    }, max(value, params) {
      return this.check(_lte(value, params));
    }, int(params) {
      return this.check(int(params));
    }, safe(params) {
      return this.check(int(params));
    }, positive(params) {
      return this.check(_gt(0, params));
    }, nonnegative(params) {
      return this.check(_gte(0, params));
    }, negative(params) {
      return this.check(_lt(0, params));
    }, nonpositive(params) {
      return this.check(_lte(0, params));
    }, multipleOf(value, params) {
      return this.check(_multipleOf(value, params));
    }, step(value, params) {
      return this.check(_multipleOf(value, params));
    }, finite() {
      return this;
    } }));
    function number2(params) {
      return _number(ZodNumber, params);
    }
    var ZodNumberFormat = $constructor("ZodNumberFormat", (inst, def) => {
      $ZodNumberFormat.init(inst, def), ZodNumber.init(inst, def);
    });
    function int(params) {
      return _int(ZodNumberFormat, params);
    }
    var ZodBoolean = $constructor("ZodBoolean", (inst, def) => {
      $ZodBoolean.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => booleanProcessor(inst, ctx, json2, params);
    });
    function boolean2(params) {
      return _boolean(ZodBoolean, params);
    }
    var ZodUnknown = $constructor("ZodUnknown", (inst, def) => {
      $ZodUnknown.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => unknownProcessor(inst, ctx, json2, params);
    });
    function unknown() {
      return _unknown(ZodUnknown);
    }
    var ZodNever = $constructor("ZodNever", (inst, def) => {
      $ZodNever.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => neverProcessor(inst, ctx, json2, params);
    });
    function never(params) {
      return _never(ZodNever, params);
    }
    var ZodArray = $constructor("ZodArray", (inst, def) => {
      _ensureDefaultMemoizer(), $ZodArray.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => arrayProcessor(inst, ctx, json2, params), inst.element = def.element;
    }, { min(n, params) {
      return this.check(_minLength(n, params));
    }, nonempty(params) {
      return this.check(_minLength(1, params));
    }, max(n, params) {
      return this.check(_maxLength(n, params));
    }, length(n, params) {
      return this.check(_length(n, params));
    }, unwrap() {
      return this.element;
    } });
    function array(element, params) {
      return _array(ZodArray, element, params);
    }
    var ZodObject = $constructor("ZodObject", (inst, def) => {
      _ensureDefaultMemoizer(), $ZodObjectJIT.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => objectProcessor(inst, ctx, json2, params), util_exports.installLazyProp(inst, "shape", (self) => self._zod.def.shape, false);
    }, { keyof() {
      return _enum(Object.keys(this._zod.def.shape));
    }, catchall(catchall) {
      return this.clone(util_exports.mergeDefs(this._zod.def, { catchall }));
    }, passthrough() {
      return this.clone(util_exports.mergeDefs(this._zod.def, { catchall: unknown() }));
    }, loose() {
      return this.clone(util_exports.mergeDefs(this._zod.def, { catchall: unknown() }));
    }, strict() {
      return this.clone(util_exports.mergeDefs(this._zod.def, { catchall: never() }));
    }, strip() {
      return this.clone(util_exports.mergeDefs(this._zod.def, { catchall: void 0 }));
    }, extend(incoming) {
      return util_exports.extend(this, incoming);
    }, safeExtend(incoming) {
      return util_exports.safeExtend(this, incoming);
    }, merge(other) {
      return util_exports.merge(this, other);
    }, pick(mask) {
      return util_exports.pick(this, mask);
    }, omit(mask) {
      return util_exports.omit(this, mask);
    }, partial(...args) {
      return util_exports.partial(ZodOptional, this, args[0]);
    }, exactPartial(...args) {
      return util_exports.partial(ZodExactOptional, this, args[0], "exactPartial");
    }, required(...args) {
      return util_exports.required(ZodNonOptional, this, args[0]);
    } });
    function object(shape, params) {
      let def = { type: "object", shape: shape ?? {}, ...util_exports.normalizeParams(params) };
      return new ZodObject(def);
    }
    var ZodUnion = $constructor("ZodUnion", (inst, def) => {
      $ZodUnion.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => unionProcessor(inst, ctx, json2, params), inst.options = def.options;
    });
    function union(options, params) {
      return new ZodUnion({ type: "union", options, ...util_exports.normalizeParams(params) });
    }
    var ZodIntersection = $constructor("ZodIntersection", (inst, def) => {
      $ZodIntersection.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => intersectionProcessor(inst, ctx, json2, params);
    });
    function intersection(left, right) {
      return new ZodIntersection({ type: "intersection", left, right });
    }
    var ZodEnum = $constructor("ZodEnum", (inst, def) => {
      $ZodEnum.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => enumProcessor(inst, ctx, json2, params), inst.enum = def.entries, inst.options = [...inst._zod.values];
      let keys = new Set(Object.keys(def.entries));
      inst.extract = (values, params) => {
        let newEntries = {};
        for (let value of values) if (keys.has(value)) newEntries[value] = def.entries[value];
        else throw new Error(`Key ${value} not found in enum`);
        return new ZodEnum({ ...def, checks: [], ...util_exports.normalizeParams(params), entries: newEntries });
      }, inst.exclude = (values, params) => {
        let newEntries = { ...def.entries };
        for (let value of values) if (keys.has(value)) delete newEntries[value];
        else throw new Error(`Key ${value} not found in enum`);
        return new ZodEnum({ ...def, checks: [], ...util_exports.normalizeParams(params), entries: newEntries });
      };
    });
    function _enum(values, params) {
      let entries = Array.isArray(values) ? Object.fromEntries(values.map((v) => [v, v])) : values;
      return new ZodEnum({ type: "enum", entries, ...util_exports.normalizeParams(params) });
    }
    var ZodLiteral = $constructor("ZodLiteral", (inst, def) => {
      $ZodLiteral.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => literalProcessor(inst, ctx, json2, params), inst.values = new Set(def.values), Object.defineProperty(inst, "value", { get() {
        if (def.values.length > 1) throw new Error("This schema contains multiple valid literal values. Use `.values` instead.");
        return def.values[0];
      } });
    });
    function literal(value, params) {
      return new ZodLiteral({ type: "literal", values: Array.isArray(value) ? value : [value], ...util_exports.normalizeParams(params) });
    }
    var ZodTransform = $constructor("ZodTransform", (inst, def) => {
      _ensureDefaultMemoizer(), $ZodTransform.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => transformProcessor(inst, ctx, json2, params), inst._zod.parse = (payload, _ctx) => {
        if (_ctx.direction === "backward") throw new $ZodEncodeError(inst.constructor.name);
        payload.addIssue = (issue2) => {
          if (typeof issue2 == "string") payload.issues.push(util_exports.issue(issue2, payload.value, def));
          else {
            let _issue = issue2;
            _issue.fatal && (_issue.continue = false), _issue.code ?? (_issue.code = "custom"), "input" in _issue || (_issue.input = payload.value), _issue.inst ?? (_issue.inst = inst), payload.issues.push(util_exports.issue(_issue));
          }
        };
        let output = def.transform(payload.value, payload);
        return output instanceof Promise ? output.then((output2) => (payload.value = output2, payload)) : (payload.value = output, payload);
      };
    });
    function transform(fn) {
      return new ZodTransform({ type: "transform", transform: fn });
    }
    var ZodOptional = $constructor("ZodOptional", (inst, def) => {
      $ZodOptional.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => optionalProcessor(inst, ctx, json2, params), inst.unwrap = () => inst._zod.def.innerType;
    });
    function optional(innerType) {
      return new ZodOptional({ type: "optional", innerType });
    }
    var ZodExactOptional = $constructor("ZodExactOptional", (inst, def) => {
      $ZodExactOptional.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => optionalProcessor(inst, ctx, json2, params), inst.unwrap = () => inst._zod.def.innerType;
    });
    function exactOptional(innerType) {
      return new ZodExactOptional({ type: "optional", innerType });
    }
    var ZodNullable = $constructor("ZodNullable", (inst, def) => {
      $ZodNullable.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => nullableProcessor(inst, ctx, json2, params), inst.unwrap = () => inst._zod.def.innerType;
    });
    function nullable(innerType) {
      return new ZodNullable({ type: "nullable", innerType });
    }
    var ZodDefault = $constructor("ZodDefault", (inst, def) => {
      $ZodDefault.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => defaultProcessor(inst, ctx, json2, params), inst.unwrap = () => inst._zod.def.innerType, inst.removeDefault = inst.unwrap;
    });
    function _default(innerType, defaultValue) {
      return new ZodDefault({ type: "default", innerType, get defaultValue() {
        return typeof defaultValue == "function" ? defaultValue() : util_exports.shallowClone(defaultValue);
      } });
    }
    var ZodPrefault = $constructor("ZodPrefault", (inst, def) => {
      $ZodPrefault.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => prefaultProcessor(inst, ctx, json2, params), inst.unwrap = () => inst._zod.def.innerType;
    });
    function prefault(innerType, defaultValue) {
      return new ZodPrefault({ type: "prefault", innerType, get defaultValue() {
        return typeof defaultValue == "function" ? defaultValue() : util_exports.shallowClone(defaultValue);
      } });
    }
    var ZodNonOptional = $constructor("ZodNonOptional", (inst, def) => {
      $ZodNonOptional.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => nonoptionalProcessor(inst, ctx, json2, params), inst.unwrap = () => inst._zod.def.innerType;
    });
    function nonoptional(innerType, params) {
      return new ZodNonOptional({ type: "nonoptional", innerType, ...util_exports.normalizeParams(params) });
    }
    var ZodCatch = $constructor("ZodCatch", (inst, def) => {
      $ZodCatch.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => catchProcessor(inst, ctx, json2, params), inst.unwrap = () => inst._zod.def.innerType, inst.removeCatch = inst.unwrap;
    });
    function _catch(innerType, catchValue) {
      return new ZodCatch({ type: "catch", innerType, catchValue: typeof catchValue == "function" ? catchValue : util_exports.constantCatch(catchValue) });
    }
    var ZodPipe = $constructor("ZodPipe", (inst, def) => {
      $ZodPipe.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => pipeProcessor(inst, ctx, json2, params), inst.in = def.in, inst.out = def.out;
    });
    function pipe(in_, out) {
      return new ZodPipe({ type: "pipe", in: in_, out });
    }
    var ZodReadonly = $constructor("ZodReadonly", (inst, def) => {
      $ZodReadonly.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => readonlyProcessor(inst, ctx, json2, params), inst.unwrap = () => inst._zod.def.innerType;
    });
    function readonly(innerType) {
      return new ZodReadonly({ type: "readonly", innerType });
    }
    var ZodCustom = $constructor("ZodCustom", (inst, def) => {
      $ZodCustom.init(inst, def), ZodType.init(inst, def), inst._zod.processJSONSchema = (ctx, json2, params) => customProcessor(inst, ctx, json2, params);
    });
    function refine(fn, _params = {}) {
      return _refine(ZodCustom, fn, _params);
    }
    function superRefine(fn, params) {
      return _superRefine(fn, params);
    }
    var telemetryConfigSchema = object({ enabled: boolean2().optional() });
    var guidanceConfigSchema = object({ enabled: boolean2().optional() });
    var updatesConfigSchema = object({ auto: boolean2().optional(), bypassMinReleaseAge: boolean2().optional() });
    var credStorageSchema = union([literal("auto"), literal("file"), literal("keyring")]);
    var dpopPublicKeySchema = object({ kty: literal("EC"), crv: literal("P-256"), x: string2(), y: string2() });
    var dpopPrivateKeySchema = dpopPublicKeySchema.and(union([object({ d: string2() }), object({ secureEnclave: string2(), sealed: string2() }), object({ tpm: string2(), sealed: string2() }), object({ tpmPublic: string2(), sealed: string2() })]));
    var authConfigSchema = object({ "// Note": string2().optional(), "// Docs": string2().optional(), skipWrite: boolean2().optional(), token: string2().optional(), userId: string2().optional(), cachedUser: object({ id: string2(), username: string2() }).optional(), refreshToken: string2().optional(), expiresAt: number2().optional(), tokenSource: union([literal("flag"), literal("env")]).optional(), dpop: object({ key: dpopPrivateKeySchema }).optional() });
    var authFileConfigSchema = authConfigSchema.omit({ tokenSource: true });
    var globalConfigSchema = object({ "// Note": string2().optional(), "// Docs": string2().optional(), credStorage: credStorageSchema.optional(), currentTeam: string2().optional(), api: string2().optional(), telemetry: telemetryConfigSchema.optional(), guidance: guidanceConfigSchema.optional(), updates: updatesConfigSchema.optional(), useNativeBinary: boolean2().optional(), nativeBinaryAutoOptIn: boolean2().optional(), usedBefore: boolean2().optional(), loginWelcomeSeen: boolean2().optional(), loginIntroductionSeen: boolean2().optional(), mfaReminderCheckedAt: number2().optional() });
    function formatCredStorageError(value) {
      return `Invalid value for \`credStorage\`: ${JSON.stringify(value)}. Expected one of: ${CRED_STORAGE_CONFIG_VALUES.map((storage) => JSON.stringify(storage)).join(", ")}.`;
    }
    var telemetryConfigSchema2 = telemetryConfigSchema.passthrough();
    var guidanceConfigSchema2 = guidanceConfigSchema.passthrough();
    var updatesConfigSchema2 = updatesConfigSchema.passthrough();
    var credStorageSchema2 = _enum(CRED_STORAGE_CONFIG_VALUES, { error: (issue2) => formatCredStorageError(issue2.input) }).optional();
    var globalConfigSchema2 = globalConfigSchema.extend({ credStorage: credStorageSchema2, telemetry: telemetryConfigSchema2.optional(), guidance: guidanceConfigSchema2.optional(), updates: updatesConfigSchema2.optional() }).passthrough();
    var authConfigSchema2 = authConfigSchema.passthrough();
    var import_node_fs2 = __toESM2(__require("fs"));
    var import_node_path2 = __toESM2(__require("path"));
    var import_node_fs = __toESM2(__require("fs"));
    var import_node_path = __toESM2(__require("path"));
    var import_node_os = __require("os");
    function isReadableDirectory(targetPath) {
      try {
        return import_node_fs.default.lstatSync(targetPath).isDirectory();
      } catch {
        return false;
      }
    }
    function getAppPaths(appName) {
      return require_xdg_app_paths()(appName);
    }
    function getDataDirectories(appName) {
      return getAppPaths(appName).dataDirs();
    }
    function getDataPath() {
      return getDataDirectories("com.vercel.cli")[0];
    }
    function getCachePath() {
      let xdgCacheHome = process.env.XDG_CACHE_HOME;
      return xdgCacheHome ? import_node_path.default.join(xdgCacheHome, "com.vercel.cli") : getAppPaths("com.vercel.cli").cache();
    }
    function getLegacyWindowsDataDirectory() {
      if (process.platform !== "win32" || process.env.XDG_DATA_HOME) return;
      let appData = process.env.APPDATA || import_node_path.default.join((0, import_node_os.homedir)(), "AppData", "Roaming");
      return import_node_path.default.join(appData, "xdg.data", "com.vercel.cli");
    }
    function getGlobalPathConfig() {
      let vercelDirectories = getDataDirectories("com.vercel.cli"), legacyWindowsDirectory = getLegacyWindowsDataDirectory();
      return [...vercelDirectories, ...legacyWindowsDirectory ? [legacyWindowsDirectory] : [], import_node_path.default.join((0, import_node_os.homedir)(), ".now"), ...getDataDirectories("now")].find((configPath) => isReadableDirectory(configPath)) || vercelDirectories[0];
    }
    function getConfigFilePath(configDir) {
      return import_node_path.default.join(configDir, "config.json");
    }
    function getAuthConfigFilePath(configDir) {
      return import_node_path.default.join(configDir, "auth.json");
    }
    function getDpopAuthConfigFilePath(configDir) {
      return import_node_path.default.join(configDir, "credentials.json");
    }
    var DOCS_URL = "https://vercel.com/docs/projects/project-configuration/global-configuration";
    var defaultGlobalConfig = { "// Note": "This is your Vercel config file. For more information see the global configuration documentation.", "// Docs": `${DOCS_URL}#config.json`, usedBefore: false };
    function getDefaultAuthConfig() {
      return { "// Note": "This is your Vercel credentials file. DO NOT SHARE!", "// Docs": `${DOCS_URL}#auth.json` };
    }
    var defaultAuthConfig = getDefaultAuthConfig();
    function normalizeConfigError(error2) {
      if (error2 instanceof ZodError) {
        let credStorageIssue = error2.issues.find((issue2) => issue2.path[0] === "credStorage");
        if (credStorageIssue) throw new Error(credStorageIssue.message);
      }
      throw error2;
    }
    function parseGlobalConfig(value) {
      try {
        return globalConfigSchema2.parse(value);
      } catch (error2) {
        normalizeConfigError(error2);
      }
    }
    function parseAuthConfig(value) {
      return authConfigSchema2.parse(value);
    }
    function parseAuthFileConfig(value) {
      let { tokenSource, ...authConfig } = parseAuthConfig(value);
      return authConfig;
    }
    function readJsonFileSync(filePath) {
      let content = import_node_fs2.default.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
      return JSON.parse(content);
    }
    function writeJsonFileSync(filePath, value, options = {}) {
      let directory = import_node_path2.default.dirname(filePath), tempFilePath = import_node_path2.default.join(directory, `.${import_node_path2.default.basename(filePath)}.${process.pid}.${Date.now()}.tmp`), content = `${JSON.stringify(value, null, options.indent ?? 2)}
`;
      import_node_fs2.default.mkdirSync(directory, { recursive: true });
      try {
        import_node_fs2.default.writeFileSync(tempFilePath, content, { encoding: "utf8", mode: options.mode }), import_node_fs2.default.renameSync(tempFilePath, filePath);
      } catch (error2) {
        try {
          import_node_fs2.default.rmSync(tempFilePath, { force: true });
        } catch {
        }
        throw error2;
      }
    }
    function readConfigFile(configPath, schema) {
      return schema.parse(readJsonFileSync(configPath));
    }
    function writeConfigFile(configPath, schema, config2, options) {
      let normalizedConfig = encode(schema, config2);
      writeJsonFileSync(configPath, normalizedConfig, { indent: 2, ...options });
    }
    function readGlobalConfigFile(configPath) {
      try {
        return readConfigFile(configPath, globalConfigSchema2);
      } catch (error2) {
        normalizeConfigError(error2);
      }
    }
    function writeGlobalConfigFile(configPath, config2) {
      writeConfigFile(configPath, globalConfigSchema2, config2);
    }
    function readAuthConfigFile(configPath) {
      return readConfigFile(configPath, authConfigSchema2);
    }
    function readAuthFileConfig(configPath) {
      return parseAuthFileConfig(readJsonFileSync(configPath));
    }
    function readAuthConfig(configDir) {
      return readAuthConfigFile(getAuthConfigFilePath(configDir));
    }
    function tryReadAuthConfig(configDir) {
      try {
        return readAuthConfig(configDir);
      } catch {
        return null;
      }
    }
    function writeAuthConfigFile(configPath, authConfig) {
      authConfig.skipWrite || writeConfigFile(configPath, authConfigSchema2, authConfig, { mode: 384 });
    }
    function writeAuthConfig(configDir, authConfig) {
      writeAuthConfigFile(getAuthConfigFilePath(configDir), authConfig);
    }
    function deleteAuthConfigFile(configPath) {
      import_node_fs2.default.rmSync(configPath, { force: true });
    }
    function deleteAuthConfig(configDir) {
      deleteAuthConfigFile(getAuthConfigFilePath(configDir));
    }
    var TOKEN_STORAGE_ENV = "VERCEL_TOKEN_STORAGE";
    function isErrnoException(error2) {
      return typeof error2 == "object" && error2 !== null && "code" in error2;
    }
    function isCredStorage(value) {
      return CRED_STORAGE_CONFIG_VALUES.includes(value);
    }
    function formatCredStorageError2(value, source) {
      return `Invalid value for \`${source}\`: ${JSON.stringify(value)}. Expected one of: ${CRED_STORAGE_CONFIG_VALUES.map((storage) => JSON.stringify(storage)).join(", ")}.`;
    }
    function parseCredStorage(value, source = "credStorage") {
      if (!(typeof value > "u")) {
        if (isCredStorage(value)) return value;
        throw new Error(formatCredStorageError2(value, source));
      }
    }
    function authConfigHasUsableTokenData(value) {
      if (!value || typeof value != "object") return false;
      let authConfig = value;
      return typeof authConfig.token == "string" && authConfig.token.length > 0 || typeof authConfig.refreshToken == "string" && authConfig.refreshToken.length > 0;
    }
    function getLikelyAutoCredStorage(configDir) {
      try {
        return authConfigHasUsableTokenData(readAuthConfigFile(getAuthConfigFilePath(configDir))) ? "file" : "keyring";
      } catch {
        return "keyring";
      }
    }
    function getLikelyConfiguredCredStorage(configDir, credStorage) {
      return credStorage === "keyring" ? "keyring" : credStorage !== "auto" ? DEFAULT_CRED_STORAGE : getLikelyAutoCredStorage(configDir);
    }
    function getLikelyEffectiveCredStorage(configDir) {
      let config2 = {}, credStorageOverride = process.env[TOKEN_STORAGE_ENV];
      if (typeof credStorageOverride < "u") return getLikelyConfiguredCredStorage(configDir, parseCredStorage(credStorageOverride, TOKEN_STORAGE_ENV));
      try {
        let parsed = readGlobalConfigFile(getConfigFilePath(configDir));
        config2 = { ...parsed, credStorage: parseCredStorage(parsed.credStorage) };
      } catch (error2) {
        if (!(isErrnoException(error2) && error2.code === "ENOENT")) throw error2;
      }
      return getLikelyConfiguredCredStorage(configDir, config2.credStorage);
    }
  }
});

// node_modules/@vercel/oidc/dist/token-io.js
var require_token_io = __commonJS({
  "node_modules/@vercel/oidc/dist/token-io.js"(exports, module) {
    "use strict";
    var __create2 = Object.create;
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __getProtoOf2 = Object.getPrototypeOf;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toESM2 = (mod, isNodeMode, target) => (target = mod != null ? __create2(__getProtoOf2(mod)) : {}, __copyProps2(
      // If the importer is in node compatibility mode or this is not an ESM
      // file that has been converted to a CommonJS file using a Babel-
      // compatible transform (i.e. "__esModule" has not been set), then set
      // "default" to the CommonJS "module.exports" for node compatibility.
      isNodeMode || !mod || !mod.__esModule ? __defProp2(target, "default", { value: mod, enumerable: true }) : target,
      mod
    ));
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var token_io_exports = {};
    __export(token_io_exports, {
      findRootDir: () => findRootDir,
      getUserDataDir: () => getUserDataDir
    });
    module.exports = __toCommonJS(token_io_exports);
    var import_path = __toESM2(__require("path"));
    var import_fs = __toESM2(__require("fs"));
    var import_os = __toESM2(__require("os"));
    var import_token_error = require_token_error();
    function findRootDir() {
      try {
        let dir = process.cwd();
        while (dir !== import_path.default.dirname(dir)) {
          const pkgPath = import_path.default.join(dir, ".vercel");
          if (import_fs.default.existsSync(pkgPath)) {
            return dir;
          }
          dir = import_path.default.dirname(dir);
        }
      } catch (_e) {
        throw new import_token_error.VercelOidcTokenError(
          "Token refresh only supported in node server environments"
        );
      }
      return null;
    }
    function getUserDataDir() {
      if (process.env.XDG_DATA_HOME) {
        return process.env.XDG_DATA_HOME;
      }
      switch (import_os.default.platform()) {
        case "darwin":
          return import_path.default.join(import_os.default.homedir(), "Library/Application Support");
        case "linux":
          return import_path.default.join(import_os.default.homedir(), ".local/share");
        case "win32":
          if (process.env.LOCALAPPDATA) {
            return process.env.LOCALAPPDATA;
          }
          return null;
        default:
          return null;
      }
    }
  }
});

// node_modules/@vercel/oidc/dist/oauth.js
var require_oauth = __commonJS({
  "node_modules/@vercel/oidc/dist/oauth.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var oauth_exports = {};
    __export(oauth_exports, {
      processTokenResponse: () => processTokenResponse,
      refreshTokenRequest: () => refreshTokenRequest
    });
    module.exports = __toCommonJS(oauth_exports);
    var import_os = __require("os");
    var VERCEL_ISSUER = "https://vercel.com";
    var VERCEL_CLI_CLIENT_ID = "cl_HYyOPBNtFMfHhaUn9L4QPfTZz6TP47bp";
    var userAgent = `@vercel/oidc node-${process.version} ${(0, import_os.platform)()} (${(0, import_os.arch)()}) ${(0, import_os.hostname)()}`;
    var _tokenEndpoint = null;
    async function getTokenEndpoint() {
      if (_tokenEndpoint) {
        return _tokenEndpoint;
      }
      const discoveryUrl = `${VERCEL_ISSUER}/.well-known/openid-configuration`;
      const response = await fetch(discoveryUrl, {
        headers: { "user-agent": userAgent }
      });
      if (!response.ok) {
        throw new Error("Failed to discover OAuth endpoints");
      }
      const metadata = await response.json();
      if (!metadata || typeof metadata.token_endpoint !== "string") {
        throw new Error("Invalid OAuth discovery response");
      }
      const endpoint = metadata.token_endpoint;
      _tokenEndpoint = endpoint;
      return endpoint;
    }
    async function refreshTokenRequest(options) {
      const tokenEndpoint = await getTokenEndpoint();
      return await fetch(tokenEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "user-agent": userAgent
        },
        body: new URLSearchParams({
          client_id: VERCEL_CLI_CLIENT_ID,
          grant_type: "refresh_token",
          ...options
        })
      });
    }
    async function processTokenResponse(response) {
      const json2 = await response.json();
      if (!response.ok) {
        const errorMsg = typeof json2 === "object" && json2 && "error" in json2 ? String(json2.error) : "Token refresh failed";
        return [new Error(errorMsg)];
      }
      if (typeof json2 !== "object" || json2 === null) {
        return [new Error("Invalid token response")];
      }
      if (typeof json2.access_token !== "string") {
        return [new Error("Missing access_token in response")];
      }
      if (json2.token_type !== "Bearer") {
        return [new Error("Invalid token_type in response")];
      }
      if (typeof json2.expires_in !== "number") {
        return [new Error("Missing expires_in in response")];
      }
      return [null, json2];
    }
  }
});

// node_modules/@vercel/oidc/dist/auth-errors.js
var require_auth_errors = __commonJS({
  "node_modules/@vercel/oidc/dist/auth-errors.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var auth_errors_exports = {};
    __export(auth_errors_exports, {
      AccessTokenMissingError: () => AccessTokenMissingError2,
      RefreshAccessTokenFailedError: () => RefreshAccessTokenFailedError2
    });
    module.exports = __toCommonJS(auth_errors_exports);
    var AccessTokenMissingError2 = class extends Error {
      constructor() {
        super(
          "No authentication found. Please log in with the Vercel CLI (vercel login)."
        );
        this.name = "AccessTokenMissingError";
      }
    };
    var RefreshAccessTokenFailedError2 = class extends Error {
      constructor(cause) {
        super("Failed to refresh authentication token.");
        this.name = "RefreshAccessTokenFailedError";
        if (cause !== void 0) {
          this.cause = cause;
        }
      }
    };
  }
});

// node_modules/@vercel/oidc/dist/token-util.js
var require_token_util = __commonJS({
  "node_modules/@vercel/oidc/dist/token-util.js"(exports, module) {
    "use strict";
    var __create2 = Object.create;
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __getProtoOf2 = Object.getPrototypeOf;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toESM2 = (mod, isNodeMode, target) => (target = mod != null ? __create2(__getProtoOf2(mod)) : {}, __copyProps2(
      // If the importer is in node compatibility mode or this is not an ESM
      // file that has been converted to a CommonJS file using a Babel-
      // compatible transform (i.e. "__esModule" has not been set), then set
      // "default" to the CommonJS "module.exports" for node compatibility.
      isNodeMode || !mod || !mod.__esModule ? __defProp2(target, "default", { value: mod, enumerable: true }) : target,
      mod
    ));
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var token_util_exports = {};
    __export(token_util_exports, {
      assertVercelOidcTokenResponse: () => assertVercelOidcTokenResponse,
      findProjectInfo: () => findProjectInfo,
      getTokenPayload: () => getTokenPayload,
      getVercelOidcToken: () => getVercelOidcToken2,
      getVercelOidcTokenFromCli: () => getVercelOidcTokenFromCli,
      getVercelToken: () => getVercelToken2,
      isExpired: () => isExpired,
      loadToken: () => loadToken,
      saveToken: () => saveToken
    });
    module.exports = __toCommonJS(token_util_exports);
    var path = __toESM2(__require("path"));
    var fs = __toESM2(__require("fs"));
    var import_cli_exec = require_dist();
    var import_cli_config = require_dist2();
    var import_token_error = require_token_error();
    var import_token_io = require_token_io();
    var import_oauth = require_oauth();
    var import_auth_errors = require_auth_errors();
    async function getVercelToken2(options) {
      const configDir = (0, import_cli_config.getGlobalPathConfig)();
      const authConfig = (0, import_cli_config.tryReadAuthConfig)(configDir);
      if (!authConfig || !authConfig.token && !authConfig.refreshToken) {
        throw new import_auth_errors.AccessTokenMissingError();
      }
      if (isValidAccessToken(authConfig, options?.expirationBufferMs)) {
        return authConfig.token;
      }
      if (!authConfig.refreshToken) {
        (0, import_cli_config.writeAuthConfig)(configDir, {});
        throw new import_auth_errors.RefreshAccessTokenFailedError("No refresh token available");
      }
      try {
        const tokenResponse = await (0, import_oauth.refreshTokenRequest)({
          refresh_token: authConfig.refreshToken
        });
        const [tokensError, tokens] = await (0, import_oauth.processTokenResponse)(tokenResponse);
        if (tokensError || !tokens) {
          (0, import_cli_config.writeAuthConfig)(configDir, {});
          throw new import_auth_errors.RefreshAccessTokenFailedError(tokensError);
        }
        const updatedConfig = {
          token: tokens.access_token,
          expiresAt: Math.floor(Date.now() / 1e3) + tokens.expires_in,
          refreshToken: tokens.refresh_token
        };
        (0, import_cli_config.writeAuthConfig)(configDir, updatedConfig);
        return updatedConfig.token;
      } catch (error) {
        (0, import_cli_config.writeAuthConfig)(configDir, {});
        if (error instanceof import_auth_errors.AccessTokenMissingError || error instanceof import_auth_errors.RefreshAccessTokenFailedError) {
          throw error;
        }
        throw new import_auth_errors.RefreshAccessTokenFailedError(error);
      }
    }
    function isValidAccessToken(authConfig, expirationBufferMs = 0) {
      if (!authConfig.token)
        return false;
      if (typeof authConfig.expiresAt !== "number")
        return true;
      const nowInSeconds = Math.floor(Date.now() / 1e3);
      const bufferInSeconds = expirationBufferMs / 1e3;
      return authConfig.expiresAt >= nowInSeconds + bufferInSeconds;
    }
    var CLI_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
    function assertCliId(value, kind) {
      if (!CLI_ID_PATTERN.test(value)) {
        throw new import_token_error.VercelOidcTokenError(
          `Failed to refresh OIDC token: ${JSON.stringify(value)} is not a valid ${kind} ID or name. Try re-linking your project with \`vc link\``
        );
      }
    }
    async function getVercelOidcTokenFromCli(projectId, teamId) {
      assertCliId(projectId, "project");
      if (teamId) {
        assertCliId(teamId, "team");
      }
      const args = ["project", "token", projectId, "--format=json"];
      if (teamId) {
        args.push("--scope", teamId);
      }
      try {
        const { stdout } = await (0, import_cli_exec.execVercelCli)(args, { localBin: false });
        let parsedOutput;
        if (typeof stdout !== "string") {
          throw new import_token_error.VercelOidcTokenError(
            "Failed to refresh OIDC token: `vercel project token` did not return stdout"
          );
        }
        try {
          parsedOutput = JSON.parse(stdout);
        } catch {
          throw new import_token_error.VercelOidcTokenError(
            "Failed to refresh OIDC token: `vercel project token` returned invalid JSON: " + stdout
          );
        }
        assertVercelOidcTokenResponse(parsedOutput);
        return parsedOutput;
      } catch (error) {
        if (error instanceof import_token_error.VercelOidcTokenError) {
          throw error;
        }
        let message = error instanceof Error ? error.message : "";
        const stderr = error instanceof import_cli_exec.VercelCliError ? error.stderr?.trim() : void 0;
        if (stderr && !message.includes(stderr)) {
          message = `${message}
${stderr}`.trim();
        }
        throw new import_token_error.VercelOidcTokenError(
          message ? `Failed to refresh OIDC token with the Vercel CLI: ${message}` : "Failed to refresh OIDC token with the Vercel CLI"
        );
      }
    }
    async function getVercelOidcToken2(authToken, projectId, teamId) {
      const url = `https://api.vercel.com/v1/projects/${projectId}/token?source=vercel-oidc-refresh${teamId ? `&teamId=${teamId}` : ""}`;
      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${authToken}`
        }
      });
      if (!res.ok) {
        throw new import_token_error.VercelOidcTokenError(
          `Failed to refresh OIDC token: ${res.statusText}`
        );
      }
      const tokenRes = await res.json();
      assertVercelOidcTokenResponse(tokenRes);
      return tokenRes;
    }
    function assertVercelOidcTokenResponse(res) {
      if (!res || typeof res !== "object") {
        throw new TypeError("Vercel OIDC token is malformed. Expected an object.");
      }
      if (!("token" in res) || typeof res.token !== "string") {
        throw new TypeError(
          "Vercel OIDC token is malformed. Expected a string-valued token property."
        );
      }
    }
    function findProjectInfo() {
      const dir = (0, import_token_io.findRootDir)();
      if (!dir) {
        throw new import_token_error.VercelOidcTokenError(
          "Unable to find project root directory. Have you linked your project with `vc link?`"
        );
      }
      const prjPath = path.join(dir, ".vercel", "project.json");
      if (!fs.existsSync(prjPath)) {
        throw new import_token_error.VercelOidcTokenError(
          "project.json not found, have you linked your project with `vc link?`"
        );
      }
      const prj = JSON.parse(fs.readFileSync(prjPath, "utf8"));
      if (typeof prj.projectId !== "string" && typeof prj.orgId !== "string") {
        throw new TypeError(
          "Expected a string-valued projectId property. Try running `vc link` to re-link your project."
        );
      }
      return { projectId: prj.projectId, teamId: prj.orgId };
    }
    function saveToken(token, projectId) {
      const dir = (0, import_token_io.getUserDataDir)();
      if (!dir) {
        throw new import_token_error.VercelOidcTokenError(
          "Unable to find user data directory. Please reach out to Vercel support."
        );
      }
      const tokenPath = path.join(dir, "com.vercel.token", `${projectId}.json`);
      const tokenJson = JSON.stringify(token);
      fs.mkdirSync(path.dirname(tokenPath), { mode: 504, recursive: true });
      fs.writeFileSync(tokenPath, tokenJson);
      fs.chmodSync(tokenPath, 432);
      return;
    }
    function loadToken(projectId) {
      const dir = (0, import_token_io.getUserDataDir)();
      if (!dir) {
        throw new import_token_error.VercelOidcTokenError(
          "Unable to find user data directory. Please reach out to Vercel support."
        );
      }
      const tokenPath = path.join(dir, "com.vercel.token", `${projectId}.json`);
      if (!fs.existsSync(tokenPath)) {
        return null;
      }
      const token = JSON.parse(fs.readFileSync(tokenPath, "utf8"));
      assertVercelOidcTokenResponse(token);
      return token;
    }
    function getTokenPayload(token) {
      const tokenParts = token.split(".");
      if (tokenParts.length !== 3) {
        throw new import_token_error.VercelOidcTokenError("Invalid token.");
      }
      const base64 = tokenParts[1].replace(/-/g, "+").replace(/_/g, "/");
      const padded = base64.padEnd(
        base64.length + (4 - base64.length % 4) % 4,
        "="
      );
      return JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
    }
    function isExpired(token, bufferMs = 0) {
      return token.exp * 1e3 < Date.now() + bufferMs;
    }
  }
});

// node_modules/@vercel/oidc/dist/token.js
var require_token = __commonJS({
  "node_modules/@vercel/oidc/dist/token.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var token_exports = {};
    __export(token_exports, {
      refreshToken: () => refreshToken
    });
    module.exports = __toCommonJS(token_exports);
    var import_cli_config = require_dist2();
    var import_token_error = require_token_error();
    var import_token_util = require_token_util();
    async function refreshToken(options) {
      let projectId = options?.project;
      let teamId = options?.team;
      if (!projectId && !teamId) {
        const projectInfo = (0, import_token_util.findProjectInfo)();
        projectId = projectInfo.projectId;
        teamId = projectInfo.teamId;
      } else if (!projectId || !teamId) {
        const projectInfo = (0, import_token_util.findProjectInfo)();
        projectId = projectId ?? projectInfo.projectId;
        teamId = teamId ?? projectInfo.teamId;
      }
      if (!projectId) {
        throw new import_token_error.VercelOidcTokenError(
          "Failed to refresh OIDC token: No project specified. Try re-linking your project with `vc link`"
        );
      }
      let maybeToken = (0, import_token_util.loadToken)(projectId);
      if (!maybeToken || (0, import_token_util.isExpired)((0, import_token_util.getTokenPayload)(maybeToken.token), options?.expirationBufferMs)) {
        const configDir = (0, import_cli_config.getGlobalPathConfig)();
        if ((0, import_cli_config.getLikelyEffectiveCredStorage)(configDir) === "keyring" || isDpopLoginEnabled()) {
          maybeToken = await (0, import_token_util.getVercelOidcTokenFromCli)(projectId, teamId);
        } else {
          const authToken = await (0, import_token_util.getVercelToken)({
            expirationBufferMs: options?.expirationBufferMs
          });
          maybeToken = await (0, import_token_util.getVercelOidcToken)(authToken, projectId, teamId);
        }
        if (!maybeToken) {
          throw new import_token_error.VercelOidcTokenError("Failed to refresh OIDC token");
        }
        (0, import_token_util.saveToken)(maybeToken, projectId);
      }
      process.env.VERCEL_OIDC_TOKEN = maybeToken.token;
      return;
    }
    function isDpopLoginEnabled() {
      return process.env.__VERCEL_FF_DPOP === "1";
    }
  }
});

// node_modules/@vercel/oidc/dist/get-vercel-oidc-token-with-refresh.js
var require_get_vercel_oidc_token_with_refresh = __commonJS({
  "node_modules/@vercel/oidc/dist/get-vercel-oidc-token-with-refresh.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var get_vercel_oidc_token_with_refresh_exports = {};
    __export(get_vercel_oidc_token_with_refresh_exports, {
      getVercelOidcToken: () => getVercelOidcToken2
    });
    module.exports = __toCommonJS(get_vercel_oidc_token_with_refresh_exports);
    var import_promises = __require("node:fs/promises");
    var import_exchange_vercel_oidc_token = require_exchange_vercel_oidc_token();
    var import_get_context = require_get_context2();
    var import_get_vercel_oidc_token_sync = require_get_vercel_oidc_token_sync();
    var import_token_error = require_token_error();
    async function getVercelOidcToken2(options) {
      let token = "";
      let err;
      const tokenFromFile = (0, import_get_context.getContext)().headers?.["x-vercel-oidc-token"] ? null : await tryOidcTokenFromFile();
      try {
        token = tokenFromFile ?? (0, import_get_vercel_oidc_token_sync.getVercelOidcTokenSync)();
      } catch (error) {
        err = error;
      }
      try {
        const [{ getTokenPayload, isExpired }, { refreshToken }] = await Promise.all([
          await Promise.resolve().then(() => __toESM(require_token_util())),
          await Promise.resolve().then(() => __toESM(require_token()))
        ]);
        if (!token || isExpired(getTokenPayload(token), options?.expirationBufferMs)) {
          await refreshToken(options);
          token = (0, import_get_vercel_oidc_token_sync.getVercelOidcTokenSync)();
        }
      } catch (error) {
        let message = err instanceof Error ? err.message : "";
        if (error instanceof Error) {
          message = `${message}
${error.message}`;
        }
        if (message) {
          throw new import_token_error.VercelOidcTokenError(message);
        }
        throw error;
      }
      if (options?.audience) {
        token = await (0, import_exchange_vercel_oidc_token.exchangeVercelOidcToken)({
          token,
          audience: options.audience,
          jti: options.jti,
          skipCache: options.skipCache
        });
      }
      return token;
    }
    async function tryOidcTokenFromFile() {
      const tokenFile = process.env.VERCEL_OIDC_TOKEN_FILE;
      if (!tokenFile) {
        return null;
      }
      const token = (await (0, import_promises.readFile)(tokenFile, "utf8")).trim();
      if (!token) {
        throw new import_token_error.VercelOidcTokenError(
          `The Vercel OIDC token file is empty: ${tokenFile}`
        );
      }
      return token;
    }
  }
});

// node_modules/@vercel/oidc/dist/index.js
var require_dist3 = __commonJS({
  "node_modules/@vercel/oidc/dist/index.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var src_exports = {};
    __export(src_exports, {
      AccessTokenMissingError: () => import_auth_errors.AccessTokenMissingError,
      RefreshAccessTokenFailedError: () => import_auth_errors.RefreshAccessTokenFailedError,
      exchangeVercelOidcToken: () => import_exchange_vercel_oidc_token.exchangeVercelOidcToken,
      getContext: () => import_get_context.getContext,
      getVercelOidcToken: () => import_get_vercel_oidc_token_with_refresh.getVercelOidcToken,
      getVercelOidcTokenSync: () => import_get_vercel_oidc_token_sync.getVercelOidcTokenSync,
      getVercelToken: () => import_token_util.getVercelToken
    });
    module.exports = __toCommonJS(src_exports);
    var import_get_vercel_oidc_token_with_refresh = require_get_vercel_oidc_token_with_refresh();
    var import_get_vercel_oidc_token_sync = require_get_vercel_oidc_token_sync();
    var import_get_context = require_get_context2();
    var import_auth_errors = require_auth_errors();
    var import_exchange_vercel_oidc_token = require_exchange_vercel_oidc_token();
    var import_token_util = require_token_util();
  }
});

// node_modules/@vercel/functions/affinity.js
var require_affinity = __commonJS({
  "node_modules/@vercel/functions/affinity.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var affinity_exports = {};
    __export(affinity_exports, {
      unstable_getAffinityHeaders: () => unstable_getAffinityHeaders2,
      unstable_getAffinityId: () => unstable_getAffinityId2
    });
    module.exports = __toCommonJS(affinity_exports);
    var import_oidc = require_dist3();
    var import_get_context = require_get_context();
    var AFFINITY_ID_HEADER = "x-vercel-affinity-id";
    function unstable_getAffinityId2() {
      return (0, import_get_context.getContext)().headers?.[AFFINITY_ID_HEADER];
    }
    async function unstable_getAffinityHeaders2(options) {
      const { affinityId, oidc } = options;
      if (typeof affinityId !== "string" || affinityId.length === 0 || affinityId.length > 256 || /[^\x21-\x7e]/.test(affinityId)) {
        throw new TypeError(
          "affinityId must contain 1 to 256 visible ASCII characters, without spaces"
        );
      }
      const headers = { [AFFINITY_ID_HEADER]: affinityId };
      if (oidc === true) {
        headers["x-vercel-trusted-oidc-idp-token"] = await (0, import_oidc.getVercelOidcToken)();
      }
      return headers;
    }
  }
});

// node_modules/@vercel/functions/index.js
var require_functions = __commonJS({
  "node_modules/@vercel/functions/index.js"(exports, module) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var src_exports = {};
    __export(src_exports, {
      addCacheTag: () => import_addcachetag.addCacheTag,
      attachDatabasePool: () => import_db_connections.attachDatabasePool,
      dangerouslyDeleteBySrcImage: () => import_purge.dangerouslyDeleteBySrcImage,
      dangerouslyDeleteByTag: () => import_purge.dangerouslyDeleteByTag,
      experimental_attachDatabasePool: () => import_db_connections.experimental_attachDatabasePool,
      experimental_upgradeWebSocket: () => import_websocket.experimental_upgradeWebSocket,
      geolocation: () => import_headers.geolocation,
      getCache: () => import_cache.getCache,
      getDeadline: () => import_deadline.getDeadline,
      getEnv: () => import_get_env.getEnv,
      invalidateBySrcImage: () => import_purge.invalidateBySrcImage,
      invalidateByTag: () => import_purge.invalidateByTag,
      ipAddress: () => import_headers.ipAddress,
      metric: () => import_metric.metric,
      next: () => import_middleware.next,
      rewrite: () => import_middleware.rewrite,
      unstable_getAffinityHeaders: () => import_affinity.unstable_getAffinityHeaders,
      unstable_getAffinityId: () => import_affinity.unstable_getAffinityId,
      upgradeWebSocket: () => import_websocket.upgradeWebSocket,
      waitUntil: () => import_wait_until.waitUntil
    });
    module.exports = __toCommonJS(src_exports);
    var import_headers = require_headers();
    var import_get_env = require_get_env();
    var import_deadline = require_deadline();
    var import_wait_until = require_wait_until();
    var import_metric = require_metric();
    var import_middleware = require_middleware();
    var import_cache = require_cache();
    var import_db_connections = require_db_connections();
    var import_purge = require_purge();
    var import_addcachetag = require_addcachetag();
    var import_websocket = require_websocket();
    var import_affinity = require_affinity();
  }
});

// functions/_lib/vercel-entry.ts
var import_functions = __toESM(require_functions(), 1);

// functions/_lib/env.ts
function json(data, status = 200, extraHeaders) {
  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(data), { status, headers });
}
function errorJson(message, status = 400) {
  return json({ ok: false, error: message }, status);
}
function nowIso() {
  return (/* @__PURE__ */ new Date()).toISOString();
}
function randomId(prefix) {
  const bytes = new Uint8Array(7);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${Date.now().toString(36)}_${hex.slice(0, 8)}`;
}
function safeJsonParse(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}
function isAllowedHttpUrl(input) {
  try {
    const u = new URL(input);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    if (h === "localhost" || h === "0.0.0.0" || h.endsWith(".local") || h.endsWith(".internal") || h === "[::1]" || h.startsWith("127.") || h.startsWith("10.") || h.startsWith("192.168.") || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || h.startsWith("169.254.")) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// functions/_lib/crypto.ts
var te = new TextEncoder();
var td = new TextDecoder();
function toHex(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
function fromBase64(b64) {
  const bin = atob(b64.trim());
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function toBase64(bytes) {
  let bin = "";
  const chunk = 32768;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}
function toBase64Url(bytes) {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromBase64Url(str) {
  const s = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = "=".repeat((4 - s.length % 4) % 4);
  return fromBase64(s + pad);
}
function timingSafeEqualStr(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", te.encode(text));
  return toHex(digest);
}
async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    te.encode(secret.trim()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const data = typeof message === "string" ? te.encode(message) : message;
  const sig = await crypto.subtle.sign("HMAC", key, data);
  return toHex(sig);
}
async function verifyPassword(password, storedHash) {
  const parts = storedHash.trim().split(":");
  if (parts.length !== 4 || parts[0] !== "pbkdf2_sha256") {
    return false;
  }
  const iterations = Number(parts[1]);
  const salt = parts[2];
  const expectedHex = parts[3];
  if (!Number.isInteger(iterations) || iterations < 1e4 || iterations > 6e5) return false;
  const baseKey = await crypto.subtle.importKey("raw", te.encode(password), "PBKDF2", false, ["deriveBits"]);
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: te.encode(salt), iterations },
    baseKey,
    256
  );
  return timingSafeEqualStr(toHex(derived), expectedHex.toLowerCase());
}
async function encryptPayloadAesGcm(obj, secretB64) {
  const keyBytes = fromBase64(secretB64);
  if (keyBytes.length !== 32) {
    throw new Error("PAYLOAD_SECRET must be 32 bytes base64");
  }
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const pt = te.encode(JSON.stringify(obj));
  const ctBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, pt);
  const ct = new Uint8Array(ctBuf);
  const combined = new Uint8Array(12 + ct.length);
  combined.set(iv, 0);
  combined.set(ct, 12);
  return toBase64Url(combined);
}
async function decryptPayloadAesGcm(token, secretB64) {
  const keyBytes = fromBase64(secretB64);
  if (keyBytes.length !== 32) {
    throw new Error("PAYLOAD_SECRET must be 32 bytes base64");
  }
  const combined = fromBase64Url(token);
  if (combined.length < 28) {
    throw new Error("Encrypted payload truncated");
  }
  const iv = combined.slice(0, 12);
  const ct = combined.slice(12);
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
  const ptBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return JSON.parse(td.decode(new Uint8Array(ptBuf)));
}
var SESSION_COOKIE_NAME = "squash_session";
var COOKIE_MAX_AGE_SEC = 400 * 24 * 60 * 60;
var TOKEN_TTL_SEC = 10 * 365 * 24 * 60 * 60;
async function createSessionToken(sessionVersion, secret) {
  const now = Math.floor(Date.now() / 1e3);
  const payload = { v: sessionVersion, iat: now, exp: now + TOKEN_TTL_SEC };
  const body = toBase64Url(te.encode(JSON.stringify(payload)));
  const sig = await hmacSha256Hex(secret, body);
  return `${body}.${sig}`;
}
async function verifySessionToken(token, expectedVersion, secret) {
  if (!token || !token.includes(".")) return { valid: false, needsRefresh: false };
  const [body, sig] = token.split(".", 2);
  if (!body || !sig) return { valid: false, needsRefresh: false };
  const expectedSig = await hmacSha256Hex(secret, body);
  if (!timingSafeEqualStr(sig, expectedSig)) return { valid: false, needsRefresh: false };
  try {
    const parsed = JSON.parse(td.decode(fromBase64Url(body)));
    const now = Math.floor(Date.now() / 1e3);
    if (parsed.v !== expectedVersion) return { valid: false, needsRefresh: false };
    if (typeof parsed.exp !== "number" || parsed.exp < now) return { valid: false, needsRefresh: false };
    const needsRefresh = now - (parsed.iat || 0) >= 86400;
    return { valid: true, needsRefresh };
  } catch {
    return { valid: false, needsRefresh: false };
  }
}
function buildSessionCookieHeader(token, requestUrl) {
  const isHttps = requestUrl.startsWith("https://");
  const parts = [
    `${SESSION_COOKIE_NAME}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${COOKIE_MAX_AGE_SEC}`,
    `Expires=${new Date(Date.now() + COOKIE_MAX_AGE_SEC * 1e3).toUTCString()}`
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}
function buildClearCookieHeader(requestUrl) {
  const isHttps = requestUrl.startsWith("https://");
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT"
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}
function getCookie(request, name) {
  const header = request.headers.get("Cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    if (k === name) return part.slice(eq + 1).trim();
  }
  return null;
}
async function verifyWebhookRequest(request, secret) {
  const ts = request.headers.get("X-Squash-Timestamp") || "";
  const sig = request.headers.get("X-Squash-Signature") || "";
  if (!ts || !sig || !/^\d+$/.test(ts)) {
    return { valid: false, bodyBytes: new Uint8Array() };
  }
  const nowSec = Math.floor(Date.now() / 1e3);
  if (Math.abs(nowSec - Number(ts)) > 600) {
    return { valid: false, bodyBytes: new Uint8Array() };
  }
  const url = new URL(request.url);
  const bodyBuf = await request.arrayBuffer();
  const bodyBytes = new Uint8Array(bodyBuf);
  const prefix = te.encode(`${ts}.${request.method.toUpperCase()}.${url.pathname}.`);
  const combined = new Uint8Array(prefix.length + bodyBytes.length);
  combined.set(prefix, 0);
  combined.set(bodyBytes, prefix.length);
  const expected = await hmacSha256Hex(secret, combined);
  return { valid: timingSafeEqualStr(sig.toLowerCase(), expected.toLowerCase()), bodyBytes };
}

// functions/_lib/bunkr.ts
var BUNKR_API = "https://dash.bunkr.cr/api";
function bunkrHeaders(token, extra) {
  return {
    token: token.trim(),
    Accept: "application/json",
    Origin: "https://dash.bunkr.cr",
    Referer: "https://dash.bunkr.cr/",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
    ...extra
  };
}
async function bunkrCheck(env) {
  try {
    const [checkRes, nodeRes] = await Promise.all([
      fetch(`${BUNKR_API}/check`, { headers: bunkrHeaders(env.BUNKR_TOKEN) }),
      fetch(`${BUNKR_API}/node`, { headers: bunkrHeaders(env.BUNKR_TOKEN) })
    ]);
    if (!checkRes.ok) {
      return { ok: false, maintenance: false, maxSize: "2000MB", maxSizeMb: 2e3, defaultChunkMb: 25, maxChunkMb: 95, error: `HTTP ${checkRes.status}` };
    }
    const c = await checkRes.json();
    const parseNum = (s, fb) => {
      const m = s?.match(/\d+/);
      return m ? Number(m[0]) : fb;
    };
    let nodeUrl;
    if (nodeRes.ok) {
      const nj = await nodeRes.json();
      if (nj.success && nj.url) nodeUrl = nj.url;
    }
    return {
      ok: !c.maintenance && Boolean(nodeUrl),
      maintenance: Boolean(c.maintenance),
      maxSize: c.maxSize || "2000MB",
      maxSizeMb: parseNum(c.maxSize, 2e3),
      defaultChunkMb: parseNum(c.chunkSize?.default, 25),
      maxChunkMb: parseNum(c.chunkSize?.max, 95),
      nodeUrl,
      error: c.maintenance ? "Bunkr maintenance mode active" : !nodeUrl ? "No active storage node returned" : void 0
    };
  } catch (err) {
    return {
      ok: false,
      maintenance: false,
      maxSize: "2000MB",
      maxSizeMb: 2e3,
      defaultChunkMb: 25,
      maxChunkMb: 95,
      error: err instanceof Error ? err.message : "Bunkr unreachable"
    };
  }
}
async function bunkrListAlbums(env) {
  const res = await fetch(`${BUNKR_API}/albums`, { headers: bunkrHeaders(env.BUNKR_TOKEN) });
  if (!res.ok) throw new Error(`Bunkr albums HTTP ${res.status}`);
  const data = await res.json();
  const domain = (data.homeDomain || "https://bunkr.cr").replace(/\/$/, "");
  return (data.albums || []).map((a) => ({
    ...a,
    url: `${domain}/a/${a.identifier}`
  }));
}
async function bunkrCreateAlbum(env, name, description = "", isPublic = false) {
  const res = await fetch(`${BUNKR_API}/albums`, {
    method: "POST",
    headers: bunkrHeaders(env.BUNKR_TOKEN, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      name: name.trim().slice(0, 120),
      description: description.trim().slice(0, 300),
      public: isPublic
    })
  });
  if (!res.ok) throw new Error(`Create album failed (HTTP ${res.status})`);
  const data = await res.json();
  if (!data.success || !data.id) {
    throw new Error(data.description || "Bunkr rejected album creation");
  }
  const albums = await bunkrListAlbums(env);
  const created = albums.find((a) => a.id === data.id);
  if (created) return created;
  return {
    id: data.id,
    name: name.trim(),
    identifier: "",
    public: isPublic,
    description,
    uploads: 0,
    size: 0,
    url: "https://dash.bunkr.cr/dashboard"
  };
}
async function bunkrListUploads(env, page = 0) {
  const res = await fetch(`${BUNKR_API}/uploads/${Math.max(0, page)}`, {
    headers: bunkrHeaders(env.BUNKR_TOKEN)
  });
  if (!res.ok) throw new Error(`Bunkr uploads HTTP ${res.status}`);
  const data = await res.json();
  const base = (data.basedomain || "https://bunkr.cr").replace(/\/$/, "");
  const files = (data.files || []).map((f) => {
    const fileUrl = f.finalurl?.startsWith("http") ? f.finalurl : f.slug ? `https://bunkr.cr/f/${f.slug}` : f.basedomain?.startsWith("http") ? `${f.basedomain.replace(/\/$/, "")}/${f.name}` : f.cdnEndpoint ? `${f.cdnEndpoint.replace(/\/$/, "")}/${f.name}` : `${base}/f/${f.name}`;
    return {
      id: f.id,
      name: f.name,
      original: f.original || f.name,
      type: f.type,
      size: Number(f.size || 0),
      timestamp: f.timestamp,
      albumid: f.albumid,
      url: fileUrl,
      thumb: f.thumb
    };
  });
  return { files, count: Number(data.count || files.length), basedomain: base };
}
async function bunkrDeleteFile(env, fileId) {
  const res = await fetch(`${BUNKR_API}/uploads/delete`, {
    method: "POST",
    headers: bunkrHeaders(env.BUNKR_TOKEN, { "Content-Type": "application/json" }),
    body: JSON.stringify({ id: fileId })
  });
  if (res.ok) {
    const j = await res.json().catch(() => ({}));
    if (j.success !== false) return;
    throw new Error(j.description || "Delete failed");
  }
  throw new Error(`Bunkr delete returned HTTP ${res.status}`);
}

// shared/presets.ts
var BASE_ENCODER_CONFIG = {
  videoCodec: "libsvtav1",
  bitDepth: 10,
  rateControl: "crf",
  crf: 46,
  bitrateKbps: 500,
  twoPass: false,
  targetSizeMb: 450,
  encoderPreset: "6",
  aqDarkBias: false,
  av1FilmGrain: 0,
  encoderProfile: "auto",
  encoderLevel: "auto",
  container: "mp4",
  faststart: true,
  extraVideoArgs: "",
  maxResolution: "1080",
  maxFps: "30",
  fpsMode: "peak",
  denoise: "off",
  deinterlace: false,
  trimStart: "",
  trimEnd: "",
  audioCodec: "copy",
  audioBitrateKbps: 192,
  audioCopyIfSmaller: true,
  audioSampleRate: "source",
  audioNormalize: false,
  keepSubtitles: true,
  embedYtdlpSubs: false,
  keepChapters: true,
  keepMetadata: true,
  sponsorBlock: false,
  unpackArchives: true,
  nonVideoPolicy: "skip",
  overLimitPolicy: "reencode_1900",
  neverInflate: true,
  autoFitTimeout: true,
  fallbackToRelease: true,
  extractPlaylist: false,
  playlistItems: "",
  ytdlpQuality: "best",
  customName: "",
  referer: "",
  userAgent: "",
  sourceOverride: "auto",
  delivery: "bunkr"
};
var BUILTIN_PRESETS = [
  {
    id: "asmr-av1-essential",
    name: "ASMR AV1 Essential",
    description: "SVT-AV1-Essential 10-bit CRF 46 \xB7 P6 (tune=0) + untouched audio copy. ~22% smaller, cleaner shadows & ~1.9\xD7 faster than HEVC.",
    badge: "Recommended",
    estLabel: "~250\u2013380 MB/hr",
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: "libsvtav1",
      bitDepth: 10,
      rateControl: "crf",
      crf: 46,
      encoderPreset: "6",
      aqDarkBias: false,
      av1FilmGrain: 0,
      maxResolution: "1080",
      maxFps: "30",
      fpsMode: "peak",
      audioCodec: "copy",
      audioBitrateKbps: 192,
      container: "mp4"
    }
  },
  {
    id: "asmr-ultra-av1",
    name: "ASMR AV1 Tiny",
    description: "SVT-AV1-Essential 10-bit CRF 50 \xB7 P5 + untouched audio copy. Maximum squeeze for smallest file sizes.",
    badge: "Smallest",
    estLabel: "~190\u2013300 MB/hr",
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: "libsvtav1",
      bitDepth: 10,
      rateControl: "crf",
      crf: 50,
      encoderPreset: "5",
      aqDarkBias: false,
      av1FilmGrain: 0,
      maxResolution: "1080",
      maxFps: "30",
      fpsMode: "peak",
      audioCodec: "copy",
      audioBitrateKbps: 160,
      container: "mp4"
    }
  },
  {
    id: "asmr-smart-crf",
    name: "ASMR HEVC CRF",
    description: "10-bit HEVC (libx265) CRF 28 with dark-scene bias (aq-mode=3) + untouched audio. Best for older iPhones (14 & below).",
    badge: "Apple / HEVC",
    estLabel: "~350\u2013550 MB/hr",
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: "libx265",
      bitDepth: 10,
      rateControl: "crf",
      crf: 28,
      encoderPreset: "medium",
      aqDarkBias: true,
      maxResolution: "1080",
      maxFps: "30",
      fpsMode: "peak",
      audioCodec: "copy",
      audioBitrateKbps: 192,
      container: "mp4"
    }
  },
  {
    id: "asmr-950k-match",
    name: "ASMR 950k (PC+)",
    description: "Matches your HandBrake 950 kbps \xB7 30 fps baseline using 2-pass 10-bit software HEVC for much sharper dark scenes.",
    badge: "PC Match",
    estLabel: "~490 MB/hr",
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: "libx265",
      bitDepth: 10,
      rateControl: "abr",
      bitrateKbps: 950,
      twoPass: true,
      encoderPreset: "medium",
      aqDarkBias: true,
      maxResolution: "1080",
      maxFps: "30",
      fpsMode: "peak",
      audioCodec: "copy",
      audioBitrateKbps: 192,
      container: "mp4"
    }
  },
  {
    id: "universal-h264",
    name: "Universal H.264",
    description: "8-bit H.264 MP4 +faststart. Guaranteed native playback in every browser, TV, and Bunkr preview player.",
    badge: "Compatible",
    estLabel: "~520\u2013800 MB/hr",
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: "libx264",
      bitDepth: 8,
      rateControl: "crf",
      crf: 24,
      encoderPreset: "medium",
      aqDarkBias: false,
      maxResolution: "1080",
      maxFps: "30",
      fpsMode: "peak",
      audioCodec: "copy",
      audioBitrateKbps: 192,
      container: "mp4"
    }
  },
  {
    id: "high-fidelity",
    name: "High Fidelity",
    description: "Near-transparent 10-bit HEVC CRF 22, original resolution & FPS, high-bitrate stereo audio for favorites.",
    badge: "Archive",
    estLabel: "~0.9\u20131.4 GB/hr",
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: "libx265",
      bitDepth: 10,
      rateControl: "crf",
      crf: 22,
      encoderPreset: "medium",
      aqDarkBias: true,
      maxResolution: "source",
      maxFps: "source",
      fpsMode: "peak",
      audioCodec: "copy",
      audioBitrateKbps: 256,
      container: "mp4"
    }
  },
  {
    id: "mobile-720p",
    name: "Mobile 720p",
    description: "Compact 720p 30 fps HEVC 10-bit with crisp stereo audio \u2014 great for phone storage & fast downloads.",
    badge: "Tiny",
    estLabel: "~200\u2013310 MB/hr",
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: "libx265",
      bitDepth: 10,
      rateControl: "crf",
      crf: 29,
      encoderPreset: "medium",
      aqDarkBias: true,
      maxResolution: "720",
      maxFps: "30",
      fpsMode: "peak",
      audioCodec: "copy",
      audioBitrateKbps: 160,
      container: "mp4"
    }
  },
  {
    id: "audio-only",
    name: "Audio Only",
    description: "Strips video completely for pure ASMR listening. Converts in seconds with minimal Actions minutes.",
    badge: "Instant",
    estLabel: "~65\u201385 MB/hr",
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: "none",
      container: "m4a",
      audioCodec: "copy",
      audioBitrateKbps: 192,
      audioCopyIfSmaller: true,
      keepSubtitles: false
    }
  }
];
var MAX_PARALLEL_RUNNERS = 20;
var DEFAULT_COMPOSER_STATE = {
  presetId: "asmr-av1-essential",
  config: { ...BUILTIN_PRESETS[0].config },
  albumMode: "none",
  albumId: "",
  newAlbumName: "",
  newAlbumPublic: false,
  maxParallel: 3,
  activeSettingsTab: "video",
  settingsExpanded: false
};
var DEFAULT_APP_SETTINGS = {
  defaultPresetId: "asmr-av1-essential",
  defaultAlbumId: "",
  defaultAlbumName: "",
  autoFitTimeout: true,
  neverInflate: true,
  fallbackToRelease: true,
  autoPurgeLogs: false,
  monthlyMinuteBudget: 2e3,
  bunkrChunkMb: 50,
  browserNotifications: true,
  discordWebhookUrl: "",
  telegramBotToken: "",
  telegramChatId: ""
};
var VIDEO_EXTENSIONS = /* @__PURE__ */ new Set([
  ".mp4",
  ".mkv",
  ".mov",
  ".avi",
  ".wmv",
  ".flv",
  ".webm",
  ".m4v",
  ".ts",
  ".m2ts",
  ".mts",
  ".mpg",
  ".mpeg",
  ".vob",
  ".ogv",
  ".3gp",
  ".divx",
  ".rmvb",
  ".asf",
  ".f4v"
]);
var ARCHIVE_EXTENSIONS = /* @__PURE__ */ new Set([
  ".zip",
  ".7z",
  ".rar",
  ".tar",
  ".gz",
  ".tgz",
  ".xz",
  ".bz2"
]);
function estimateVideoKbps(config) {
  if (config.videoCodec === "none") return 0;
  if (config.videoCodec === "copy") return 4e3;
  if (config.rateControl === "abr") return Math.max(100, config.bitrateKbps);
  const resFactor = config.maxResolution === "2160" ? 2.4 : config.maxResolution === "1440" ? 1.5 : config.maxResolution === "720" ? 0.58 : config.maxResolution === "480" ? 0.34 : 1;
  const fpsFactor = config.maxFps === "60" || config.maxFps === "source" ? 1.25 : config.maxFps === "24" ? 0.88 : 1;
  let base = 750;
  if (config.videoCodec === "libx265") {
    base = 720 * Math.pow(2, (28 - config.crf) / 6);
  } else if (config.videoCodec === "libsvtav1") {
    base = 460 * Math.pow(2, (46 - config.crf) / 9.5);
  } else if (config.videoCodec === "libx264") {
    base = 1050 * Math.pow(2, (24 - config.crf) / 6);
  }
  return Math.max(120, Math.round(base * resFactor * fpsFactor));
}
function estimateOutputSizeBytes(config, durationSec) {
  if (!durationSec || durationSec <= 0) return 0;
  if (config.videoCodec !== "none" && config.rateControl === "target_mb") {
    return Math.round(config.targetSizeMb * 1e6);
  }
  const vKbps = estimateVideoKbps(config);
  const aKbps = config.audioCodec === "none" ? 0 : config.audioCodec === "flac" ? 850 : config.audioBitrateKbps;
  return Math.round((vKbps + aKbps) * 1e3 / 8 * durationSec * 1.02);
}
function estimateEncodeMinutes(config, durationSec, cores = 2) {
  if (!durationSec || durationSec <= 0) return 0;
  if (config.videoCodec === "none" || config.videoCodec === "copy") {
    return Math.max(1, Math.ceil(durationSec / 600));
  }
  let speed = 0.45;
  if (config.videoCodec === "libx264") {
    const p = config.encoderPreset;
    speed = p === "ultrafast" ? 3.2 : p === "superfast" ? 2.4 : p === "veryfast" ? 1.8 : p === "faster" ? 1.35 : p === "fast" ? 1 : p === "medium" ? 0.72 : p === "slow" ? 0.35 : 0.16;
  } else if (config.videoCodec === "libx265") {
    const p = config.encoderPreset;
    speed = p === "ultrafast" ? 2.1 : p === "superfast" ? 1.5 : p === "veryfast" ? 0.95 : p === "faster" ? 0.62 : p === "fast" ? 0.36 : p === "medium" ? 0.25 : p === "slow" ? 0.13 : p === "slower" ? 0.065 : 0.035;
  } else if (config.videoCodec === "libsvtav1") {
    const n = Number(config.encoderPreset) || 6;
    speed = n >= 10 ? 1.2 : n >= 8 ? 0.8 : n >= 7 ? 0.62 : n >= 6 ? 0.5 : n >= 5 ? 0.43 : n >= 4 ? 0.36 : n >= 3 ? 0.22 : 0.13;
    if ((config.av1FilmGrain || 0) > 0) speed *= 0.65;
  }
  const resFactor = config.maxResolution === "2160" ? 0.28 : config.maxResolution === "1440" ? 0.55 : config.maxResolution === "720" ? 1.9 : config.maxResolution === "480" ? 3.2 : 1;
  const passFactor = config.twoPass || config.rateControl === "target_mb" ? 0.68 : 1;
  const coreFactor = Math.max(1, cores) / 2;
  const effSpeed = Math.max(0.04, speed * resFactor * passFactor * coreFactor);
  return Math.max(1, Math.ceil(durationSec / effSpeed / 60));
}

// functions/_lib/github.ts
function ghHeaders(env) {
  return {
    Authorization: `Bearer ${env.GITHUB_TOKEN.trim()}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "squash-cf-pages/1.0",
    "Content-Type": "application/json"
  };
}
function repoBase(env) {
  return `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}`;
}
async function dispatchCompressWorkflow(env, jobIds, maxParallel) {
  const clamped = Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Math.round(maxParallel || 3)));
  const matrix = { include: jobIds.map((job_id) => ({ job_id })) };
  const res = await fetch(`${repoBase(env)}/actions/workflows/compress.yml/dispatches`, {
    method: "POST",
    headers: ghHeaders(env),
    body: JSON.stringify({
      ref: env.GITHUB_BRANCH || "main",
      inputs: {
        jobs_json: JSON.stringify(matrix),
        max_parallel: String(clamped)
      }
    })
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`GitHub dispatch failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
}
async function dispatchInspectWorkflow(env, inspectionId) {
  const res = await fetch(`${repoBase(env)}/actions/workflows/inspect.yml/dispatches`, {
    method: "POST",
    headers: ghHeaders(env),
    body: JSON.stringify({
      ref: env.GITHUB_BRANCH || "main",
      inputs: { inspection_id: inspectionId }
    })
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`GitHub inspect dispatch failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
}
async function getWorkflowRun(env, runId) {
  const res = await fetch(`${repoBase(env)}/actions/runs/${runId}`, { headers: ghHeaders(env) });
  if (!res.ok) return null;
  return await res.json();
}
async function cancelWorkflowRun(env, runId) {
  const res = await fetch(`${repoBase(env)}/actions/runs/${runId}/cancel`, {
    method: "POST",
    headers: ghHeaders(env)
  });
  return res.status === 202 || res.ok;
}
async function deleteWorkflowRun(env, runId) {
  const res = await fetch(`${repoBase(env)}/actions/runs/${runId}`, {
    method: "DELETE",
    headers: ghHeaders(env)
  });
  return { ok: res.status === 204 || res.status === 404 || res.ok, status: res.status };
}
async function deleteReleaseByTag(env, tag) {
  const getRes = await fetch(`${repoBase(env)}/releases/tags/${encodeURIComponent(tag)}`, {
    headers: ghHeaders(env)
  });
  if (getRes.ok) {
    const rel = await getRes.json();
    await fetch(`${repoBase(env)}/releases/${rel.id}`, {
      method: "DELETE",
      headers: ghHeaders(env)
    });
  }
  await fetch(`${repoBase(env)}/git/refs/tags/${encodeURIComponent(tag)}`, {
    method: "DELETE",
    headers: ghHeaders(env)
  });
}
async function getRepoInfo(env) {
  try {
    const res = await fetch(repoBase(env), { headers: ghHeaders(env) });
    if (!res.ok) {
      return {
        fullName: `${env.GITHUB_OWNER}/${env.GITHUB_REPO}`,
        isPrivate: true,
        defaultBranch: env.GITHUB_BRANCH || "main",
        runnerSpec: "2 vCPU \xB7 8 GB RAM",
        ok: false,
        error: `HTTP ${res.status}`
      };
    }
    const r = await res.json();
    return {
      fullName: r.full_name,
      isPrivate: Boolean(r.private),
      defaultBranch: r.default_branch,
      runnerSpec: r.private ? "2 vCPU \xB7 8 GB RAM (Private)" : "4 vCPU \xB7 16 GB RAM (Public)",
      ok: true
    };
  } catch (err) {
    return {
      fullName: `${env.GITHUB_OWNER}/${env.GITHUB_REPO}`,
      isPrivate: true,
      defaultBranch: env.GITHUB_BRANCH || "main",
      runnerSpec: "2 vCPU \xB7 8 GB RAM",
      ok: false,
      error: err instanceof Error ? err.message : "GitHub unreachable"
    };
  }
}
async function listRecentRuns(env, perPage = 10, status) {
  const capped = Math.max(1, Math.min(100, Math.round(perPage || 10)));
  const qs = new URLSearchParams({ per_page: String(capped) });
  if (status) qs.set("status", status);
  const res = await fetch(`${repoBase(env)}/actions/runs?${qs.toString()}`, { headers: ghHeaders(env) });
  if (!res.ok) return [];
  const data = await res.json();
  return data.workflow_runs || [];
}

// functions/_lib/db.ts
async function getSessionVersion(env) {
  const row = await env.DB.prepare("SELECT session_version FROM auth_meta WHERE id = 1").first();
  return row?.session_version ?? 1;
}
async function bumpSessionVersion(env) {
  await env.DB.prepare(
    "UPDATE auth_meta SET session_version = session_version + 1, updated_at = datetime('now') WHERE id = 1"
  ).run();
  return getSessionVersion(env);
}
async function getAppSettings(env) {
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'app_settings'").first();
  if (!row) return { ...DEFAULT_APP_SETTINGS };
  return { ...DEFAULT_APP_SETTINGS, ...safeJsonParse(row.value_json, {}) };
}
async function getComposerState(env) {
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'composer_state'").first();
  if (!row) return { ...DEFAULT_COMPOSER_STATE, config: { ...DEFAULT_COMPOSER_STATE.config } };
  const parsed = safeJsonParse(row.value_json, {});
  return {
    ...DEFAULT_COMPOSER_STATE,
    ...parsed,
    config: { ...BASE_ENCODER_CONFIG, ...parsed.config || {} }
  };
}
async function saveSettingKey(env, key, value) {
  await env.DB.prepare(
    `INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).bind(key, JSON.stringify(value)).run();
}
function hydrateJobRow(row, files) {
  return {
    id: String(row.id),
    batch_id: row.batch_id ?? null,
    title: String(row.title || "Video"),
    source_url: String(row.source_url || ""),
    source_type: String(row.source_type || "direct"),
    status: String(row.status || "queued"),
    stage_label: String(row.stage_label || "Queued"),
    progress_pct: Number(row.progress_pct || 0),
    speed_text: row.speed_text ?? null,
    eta_sec: row.eta_sec !== null && row.eta_sec !== void 0 ? Number(row.eta_sec) : null,
    current_file_index: Number(row.current_file_index || 0),
    total_files_count: Number(row.total_files_count || 1),
    preset_id: String(row.preset_id || "asmr-smart-crf"),
    preset_name: String(row.preset_name || "ASMR Smart CRF"),
    config: { ...BASE_ENCODER_CONFIG, ...safeJsonParse(row.config_json, {}) },
    album_id: row.album_id ?? null,
    album_name: row.album_name ?? null,
    album_url: row.album_url ?? null,
    selected_files: row.selected_files ?? null,
    inspection_id: row.inspection_id ?? null,
    disk_cleaned: Boolean(row.disk_cleaned),
    runner_cores: row.runner_cores !== null && row.runner_cores !== void 0 ? Number(row.runner_cores) : null,
    input_size_bytes: row.input_size_bytes !== null && row.input_size_bytes !== void 0 ? Number(row.input_size_bytes) : null,
    output_size_bytes: row.output_size_bytes !== null && row.output_size_bytes !== void 0 ? Number(row.output_size_bytes) : null,
    duration_sec: row.duration_sec !== null && row.duration_sec !== void 0 ? Number(row.duration_sec) : null,
    input_info: safeJsonParse(row.input_info_json, null),
    output_info: safeJsonParse(row.output_info_json, null),
    probe_est: safeJsonParse(row.probe_est_json, null),
    destination: row.destination === "github_release" || row.destination === "telegram" || row.destination === "both" ? row.destination : "bunkr",
    release_tag: row.release_tag ?? null,
    gh_run_id: row.gh_run_id !== null && row.gh_run_id !== void 0 ? Number(row.gh_run_id) : null,
    gh_run_url: row.gh_run_url ?? null,
    gh_duration_sec: row.gh_duration_sec !== null && row.gh_duration_sec !== void 0 ? Number(row.gh_duration_sec) : null,
    log_purged: Boolean(row.log_purged),
    error_message: row.error_message ?? null,
    warnings: safeJsonParse(row.warnings_json, []),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    completed_at: row.completed_at ?? null,
    files
  };
}
async function getDashboardStats(env, budget = 2e3) {
  const monthPrefix = (/* @__PURE__ */ new Date()).toISOString().slice(0, 7);
  const agg = await env.DB.prepare(
    `SELECT
      COUNT(*) AS total_jobs,
      SUM(CASE WHEN status NOT IN ('completed','failed','cancelled') THEN 1 ELSE 0 END) AS active_jobs,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_jobs,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_jobs,
      SUM(CASE WHEN status = 'completed' THEN COALESCE(input_size_bytes, 0) ELSE 0 END) AS total_in,
      SUM(CASE WHEN status = 'completed' THEN COALESCE(output_size_bytes, 0) ELSE 0 END) AS total_out
     FROM jobs`
  ).first();
  const minAgg = await env.DB.prepare(
    `SELECT COALESCE(SUM(CAST((COALESCE(gh_duration_sec, 0) + 59) / 60 AS INTEGER)), 0) AS mins
     FROM jobs
     WHERE created_at LIKE ? AND gh_duration_sec IS NOT NULL AND gh_duration_sec > 0`
  ).bind(`${monthPrefix}%`).first();
  const totalIn = Number(agg?.total_in || 0);
  const totalOut = Number(agg?.total_out || 0);
  const saved = Math.max(0, totalIn - totalOut);
  const savedPct = totalIn > 0 ? Math.round(saved / totalIn * 1e3) / 10 : 0;
  return {
    totalJobs: Number(agg?.total_jobs || 0),
    activeJobs: Number(agg?.active_jobs || 0),
    completedJobs: Number(agg?.completed_jobs || 0),
    failedJobs: Number(agg?.failed_jobs || 0),
    totalInputBytes: totalIn,
    totalOutputBytes: totalOut,
    totalSavedBytes: saved,
    savedPct,
    monthMinutesUsed: Number(minAgg?.mins || 0),
    monthMinuteBudget: budget
  };
}
async function sendCompletionNotifications(settings, summary, fallbackCreds) {
  const fmtSize2 = (b) => {
    if (!b || b <= 0) return "?";
    if (b >= 1e9) return `${(b / 1e9).toFixed(2)} GB`;
    return `${(b / 1e6).toFixed(1)} MB`;
  };
  const fmtWall = (sec) => {
    if (!sec || sec <= 0) return "";
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    if (m >= 60) return ` \xB7 ${Math.floor(m / 60)}h ${m % 60}m`;
    if (m > 0) return ` \xB7 ${m}m ${s}s`;
    return ` \xB7 ${s}s`;
  };
  const escHtml2 = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const isOk = summary.status === "completed";
  const pct = summary.inputBytes && summary.outputBytes && summary.inputBytes > 0 ? ` (-${((summary.inputBytes - summary.outputBytes) / summary.inputBytes * 100).toFixed(1)}%)` : "";
  const line = isOk ? `\u2705 **Compressed:** ${summary.title}
${fmtSize2(summary.inputBytes)} \u2192 ${fmtSize2(summary.outputBytes)}${pct} \xB7 ${summary.fileCount || 1} file(s)${fmtWall(summary.durationWallSec)}
${summary.albumUrl || summary.firstUrl || ""}` : `\u274C **Failed:** ${summary.title}
${summary.error || "Unknown error"}`;
  const tasks = [];
  if (settings.discordWebhookUrl?.startsWith("https://")) {
    tasks.push(
      fetch(settings.discordWebhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: line.slice(0, 1900) })
      }).catch(() => {
      })
    );
  }
  const botToken = (settings.telegramBotToken || fallbackCreds?.botToken || "").trim();
  const chatId = (summary.targetChatId || settings.telegramChatId || fallbackCreds?.chatId || "").trim();
  const skipTg = isOk && Boolean(summary.telegramDelivered);
  if (botToken && chatId && !skipTg) {
    const fileUrl = summary.firstUrl && /^https?:\/\//i.test(summary.firstUrl) ? summary.firstUrl : null;
    const albumUrl = summary.albumUrl && /^https?:\/\//i.test(summary.albumUrl) ? summary.albumUrl : null;
    const html = isOk ? [
      `\u2705 <b>Compressed:</b> ${escHtml2(summary.title)}`,
      `\u{1F4E6} <code>${fmtSize2(summary.inputBytes)} \u2192 ${fmtSize2(summary.outputBytes)}${pct}</code> \xB7 ${summary.fileCount || 1} file(s)${fmtWall(summary.durationWallSec)}`,
      summary.albumName ? `\u{1F4C1} Album: <b>${escHtml2(summary.albumName)}</b>` : "",
      fileUrl ? `\u{1F517} ${escHtml2(fileUrl)}` : "",
      albumUrl && albumUrl !== fileUrl ? `\u{1F4C2} ${escHtml2(albumUrl)}` : ""
    ].filter(Boolean).join("\n") : [
      `\u274C <b>Failed:</b> ${escHtml2(summary.title)}`,
      `<code>${escHtml2((summary.error || "Unknown error").slice(0, 450))}</code>`
    ].join("\n");
    const buttons = [];
    if (isOk) {
      const row = [];
      if (fileUrl) row.push({ text: "\u{1F517} Direct Link", url: fileUrl });
      if (albumUrl) row.push({ text: "\u{1F4C2} Open Album", url: albumUrl });
      if (row.length) buttons.push(row);
    } else if (/^[A-Za-z0-9_-]{4,48}$/.test(summary.jobId)) {
      buttons.push([
        { text: "\u{1F501} Retry Job", callback_data: `retry:${summary.jobId}` },
        { text: "\u{1F4CA} Status", callback_data: "p:stat" }
      ]);
    }
    tasks.push(
      fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: html.slice(0, 4e3),
          parse_mode: "HTML",
          disable_web_page_preview: true,
          ...buttons.length ? { reply_markup: { inline_keyboard: buttons } } : {}
        })
      }).catch(() => {
      })
    );
  }
  if (tasks.length) await Promise.allSettled(tasks);
}

// shared/bencode.ts
var decoder = new TextDecoder("utf-8");
function bytesToString(bytes) {
  return decoder.decode(bytes);
}
function parseAt(buf, pos) {
  if (pos >= buf.length) throw new Error("Unexpected end of bencode data");
  const ch = buf[pos];
  if (ch === 105) {
    const end = buf.indexOf(101, pos + 1);
    if (end === -1) throw new Error("Unterminated bencode integer");
    const numStr = bytesToString(buf.subarray(pos + 1, end));
    const num = Number(numStr);
    if (!Number.isFinite(num)) throw new Error(`Invalid integer: ${numStr}`);
    return [num, end + 1];
  }
  if (ch === 108) {
    const list = [];
    let i = pos + 1;
    while (i < buf.length && buf[i] !== 101) {
      const [val, next2] = parseAt(buf, i);
      list.push(val);
      i = next2;
    }
    if (i >= buf.length) throw new Error("Unterminated bencode list");
    return [list, i + 1];
  }
  if (ch === 100) {
    const dict = {};
    let i = pos + 1;
    while (i < buf.length && buf[i] !== 101) {
      const [keyRaw, afterKey] = parseAt(buf, i);
      if (!(keyRaw instanceof Uint8Array)) throw new Error("Dict key must be bytes");
      const key = bytesToString(keyRaw);
      const [val, afterVal] = parseAt(buf, afterKey);
      dict[key] = val;
      i = afterVal;
    }
    if (i >= buf.length) throw new Error("Unterminated bencode dict");
    return [dict, i + 1];
  }
  if (ch >= 48 && ch <= 57) {
    const colon = buf.indexOf(58, pos);
    if (colon === -1) throw new Error("Malformed bencode string length");
    const len = Number(bytesToString(buf.subarray(pos, colon)));
    if (!Number.isInteger(len) || len < 0) throw new Error("Invalid bencode string length");
    const start = colon + 1;
    const end = start + len;
    if (end > buf.length) throw new Error("Bencode string out of bounds");
    return [buf.subarray(start, end), end];
  }
  throw new Error(`Unexpected bencode byte 0x${ch.toString(16)} at offset ${pos}`);
}
function getExt(name) {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
}
function parseTorrentBytes(bytes) {
  const [root] = parseAt(bytes, 0);
  if (!root || typeof root !== "object" || Array.isArray(root) || root instanceof Uint8Array) {
    throw new Error("Torrent root is not a dictionary");
  }
  const info = root.info;
  if (!info || typeof info !== "object" || Array.isArray(info) || info instanceof Uint8Array) {
    throw new Error("Missing torrent info dictionary");
  }
  const nameRaw = info["name.utf-8"] ?? info.name;
  const rootName = nameRaw instanceof Uint8Array ? bytesToString(nameRaw) : "Torrent";
  const files = [];
  let totalSizeBytes = 0;
  if (Array.isArray(info.files)) {
    info.files.forEach((entry, idx) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry) || entry instanceof Uint8Array) return;
      const len = typeof entry.length === "number" ? entry.length : 0;
      const pathArr = Array.isArray(entry["path.utf-8"]) ? entry["path.utf-8"] : Array.isArray(entry.path) ? entry.path : [];
      const parts = pathArr.filter((p) => p instanceof Uint8Array).map(bytesToString);
      if (parts.some((p) => p.startsWith("_____padding_file_"))) return;
      const relPath = parts.join("/") || `file_${idx + 1}`;
      const name = parts[parts.length - 1] || relPath;
      const ext = getExt(name);
      totalSizeBytes += len;
      files.push({
        id: String(idx + 1),
        name,
        path: `${rootName}/${relPath}`,
        sizeBytes: len,
        isVideo: VIDEO_EXTENSIONS.has(ext),
        ext
      });
    });
  } else {
    const len = typeof info.length === "number" ? info.length : 0;
    const ext = getExt(rootName);
    totalSizeBytes = len;
    files.push({
      id: "1",
      name: rootName,
      path: rootName,
      sizeBytes: len,
      isVideo: VIDEO_EXTENSIONS.has(ext),
      ext
    });
  }
  return { name: rootName, totalSizeBytes, files };
}

// functions/_lib/preflight.ts
var GIB = 1024 ** 3;
var DEFAULT_FREE_BYTES = 14 * GIB;
var MAX_RUNNER_INPUT_BYTES = 58 * GIB;
var DEFAULT_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";
var YTDLP_HOSTS = [
  "youtube.com",
  "youtu.be",
  "vimeo.com",
  "dailymotion.com",
  "twitch.tv",
  "twitter.com",
  "x.com",
  "reddit.com",
  "v.redd.it",
  "tiktok.com",
  "instagram.com",
  "facebook.com",
  "fb.watch",
  "bilibili.com",
  "nicovideo.jp",
  "soundcloud.com",
  "bandcamp.com",
  "rumble.com",
  "odysee.com",
  "kick.com",
  "streamable.com",
  "patreon.com",
  "loom.com",
  "vk.com",
  "ok.ru"
];
function getExt2(pathStr) {
  const clean = pathStr.split("?")[0].split("#")[0];
  const base = clean.split("/").pop() || "";
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot).toLowerCase() : "";
}
function classifySourceUrl(rawUrl, override = "auto") {
  if (override && override !== "auto") return override;
  const trimmed = rawUrl.trim();
  const low = trimmed.toLowerCase();
  if (low.startsWith("magnet:")) return "magnet";
  if (low.startsWith("telegram://")) return "telegram";
  let u;
  try {
    u = new URL(trimmed);
  } catch {
    return "direct";
  }
  const host = u.hostname.toLowerCase();
  const path = u.pathname.toLowerCase();
  if (path.endsWith(".torrent")) return "torrent";
  if (path.endsWith(".m3u8") || path.endsWith(".mpd")) return "hls";
  if (host.includes("pixeldrain.com") || host.includes("pixeldrain.net")) return "pixeldrain";
  if ((host === "gofile.io" || host === "www.gofile.io") && path.startsWith("/d/")) return "gofile";
  if ((host === "gofile.io" || host.endsWith(".gofile.io")) && path.startsWith("/download/")) return "direct";
  if (host.includes("drive.google.com") || host.includes("drive.usercontent.google.com")) return "gdrive";
  if (host.includes("dropbox.com") || host.includes("dropboxusercontent.com")) return "dropbox";
  if (host.includes("mediafire.com")) return "mediafire";
  if (host === "mega.nz" || host.endsWith(".mega.nz") || host === "mega.co.nz") return "mega";
  if (/(^|\.)bunkr[a-z]*\.[a-z]{2,}$/.test(host)) return "bunkr";
  if (path.endsWith(".tar.gz") || path.endsWith(".tar.xz") || path.endsWith(".tar.bz2") || ARCHIVE_EXTENSIONS.has(getExt2(path))) {
    return "archive";
  }
  if (VIDEO_EXTENSIONS.has(getExt2(path))) return "direct";
  if (YTDLP_HOSTS.some((d) => host.includes(d))) return "ytdlp";
  return "direct";
}
function extractMagnetName(uri) {
  const m = uri.match(/[?&]dn=([^&]+)/i);
  if (!m) return void 0;
  try {
    return decodeURIComponent(m[1].replace(/\+/g, " "));
  } catch {
    return m[1];
  }
}
function filenameFromUrl(url) {
  if (url.toLowerCase().startsWith("magnet:")) {
    return extractMagnetName(url) || "Magnet Torrent";
  }
  if (url.toLowerCase().startsWith("telegram://")) {
    try {
      const u = new URL(url);
      const nm = u.searchParams.get("name");
      if (nm) return decodeURIComponent(nm).slice(0, 140);
      const seg = u.pathname.split("/").filter(Boolean).pop();
      return seg ? `telegram_${seg}.mp4` : "Telegram Video";
    } catch {
      return "Telegram Video";
    }
  }
  try {
    const u = new URL(url);
    const seg = u.pathname.split("/").filter(Boolean).pop();
    if (seg) return decodeURIComponent(seg).slice(0, 140);
    return u.hostname;
  } catch {
    return "Video";
  }
}
function parseContentDisposition(cd) {
  if (!cd) return void 0;
  const utf = cd.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf) {
    try {
      return decodeURIComponent(utf[1].trim());
    } catch {
      return utf[1].trim();
    }
  }
  const std = cd.match(/filename="?([^";]+)"?/i);
  return std ? std[1].trim() : void 0;
}
async function fetchWithTimeout(url, init, timeoutMs = 6500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, redirect: "follow" });
  } finally {
    clearTimeout(timer);
  }
}
function diskFlags(sizeBytes, isArchive = false) {
  if (!sizeBytes || sizeBytes <= 0) {
    return { needsDiskCleanup: void 0, exceedsRunnerDisk: false };
  }
  const req = isArchive ? sizeBytes * 2.4 + 2.5 * GIB : sizeBytes + Math.min(sizeBytes, 2.5 * GIB) + 2.5 * GIB;
  return {
    needsDiskCleanup: req > DEFAULT_FREE_BYTES,
    exceedsRunnerDisk: sizeBytes > MAX_RUNNER_INPUT_BYTES
  };
}
async function findDuplicate(env, normalizedUrl) {
  const hash = await sha256Hex(normalizedUrl);
  const row = await env.DB.prepare(
    `SELECT j.id, j.title, j.completed_at, j.preset_name, j.album_url,
            (SELECT f.url FROM job_files f WHERE f.job_id = j.id ORDER BY f.part_index ASC LIMIT 1) AS first_url
     FROM jobs j
     WHERE j.source_url_hash = ? AND j.status = 'completed'
     ORDER BY j.completed_at DESC LIMIT 1`
  ).bind(hash).first();
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    completedAt: row.completed_at,
    presetName: row.preset_name,
    firstUrl: row.first_url || void 0,
    albumUrl: row.album_url
  };
}
function parseHlsManifest(text) {
  const variants = [];
  const lines = text.split(/\r?\n/);
  let durSum = 0;
  let hasInf = false;
  for (const line of lines) {
    if (line.startsWith("#EXT-X-STREAM-INF:")) {
      const bw = line.match(/BANDWIDTH=(\d+)/i);
      const res = line.match(/RESOLUTION=(\d+x\d+)/i);
      variants.push({
        resolution: res ? res[1] : "adaptive",
        bandwidthKbps: bw ? Math.round(Number(bw[1]) / 1e3) : 0
      });
    } else if (line.startsWith("#EXTINF:")) {
      const m = line.match(/#EXTINF:([0-9.]+)/);
      if (m) {
        durSum += Number(m[1]);
        hasInf = true;
      }
    }
  }
  variants.sort((a, b) => b.bandwidthKbps - a.bandwidthKbps);
  return { variants, durationSec: hasInf && durSum > 0 ? Math.round(durSum) : null };
}
async function runPreflightForUrl(env, rawUrl, opts = {}) {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { url: rawUrl, normalizedUrl: "", sourceType: "direct", status: "error", message: "Empty URL" };
  }
  const sourceType = classifySourceUrl(trimmed, opts.sourceOverride || "auto");
  const duplicateJob = await findDuplicate(env, trimmed);
  if (sourceType === "magnet") {
    const valid = /^magnet:\?.*xt=urn:btih:[a-zA-Z0-9]{32,40}/i.test(trimmed) || /^magnet:\?.*xt=urn:btmh:/i.test(trimmed);
    const dn = extractMagnetName(trimmed) || "Magnet Torrent";
    if (!valid) {
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType: "magnet",
        status: "error",
        message: "Invalid magnet URI (missing btih info-hash)",
        duplicateJob
      };
    }
    return {
      url: rawUrl,
      normalizedUrl: trimmed,
      sourceType: "magnet",
      status: "unverified",
      filename: dn,
      needsRemoteInspect: true,
      message: "Valid magnet \u2014 use Remote Inspect to pick files (0 idle min) or dispatch full torrent.",
      duplicateJob
    };
  }
  if (!isAllowedHttpUrl(trimmed)) {
    return {
      url: rawUrl,
      normalizedUrl: trimmed,
      sourceType,
      status: "error",
      message: "Invalid or blocked URL (only public http/https or magnet allowed)"
    };
  }
  const reqHeaders = {
    "User-Agent": opts.userAgent?.trim() || DEFAULT_UA
  };
  if (opts.referer?.trim()) reqHeaders.Referer = opts.referer.trim();
  if (opts.cookie?.trim() && !opts.cookie.includes("	")) {
    reqHeaders.Cookie = opts.cookie.trim().replace(/\r?\n/g, "; ");
  }
  const gofileToken = (env.GOFILE_TOKEN || "").trim();
  if (gofileToken) {
    try {
      const pu = new URL(trimmed);
      const ph = pu.hostname.toLowerCase();
      if ((ph === "gofile.io" || ph.endsWith(".gofile.io")) && pu.pathname.toLowerCase().startsWith("/download/")) {
        const curCookie = reqHeaders.Cookie || "";
        if (!/(^|;\s*)accountToken=/i.test(curCookie)) {
          reqHeaders.Cookie = curCookie ? `${curCookie}; accountToken=${gofileToken}` : `accountToken=${gofileToken}`;
        }
        if (!reqHeaders.Referer) reqHeaders.Referer = "https://gofile.io/";
      }
    } catch {
    }
  }
  try {
    if (sourceType === "torrent") {
      const res = await fetchWithTimeout(trimmed, { headers: reqHeaders }, 7e3);
      if (!res.ok) {
        return {
          url: rawUrl,
          normalizedUrl: trimmed,
          sourceType: "torrent",
          status: res.status === 404 || res.status === 410 ? "error" : "unverified",
          httpStatus: res.status,
          message: `Could not fetch .torrent (HTTP ${res.status})`,
          duplicateJob
        };
      }
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.byteLength > 2e6) {
        return {
          url: rawUrl,
          normalizedUrl: trimmed,
          sourceType: "torrent",
          status: "unverified",
          message: ".torrent file too large for instant preview; runner will handle it.",
          duplicateJob
        };
      }
      const parsed = parseTorrentBytes(buf);
      const inspId = randomId("insp");
      const ts = nowIso();
      await env.DB.prepare(
        `INSERT INTO inspections (id, source_url, source_type, title, status, files_json, torrent_b64, total_size_bytes, created_at, updated_at)
         VALUES (?, ?, 'torrent', ?, 'ready', ?, ?, ?, ?, ?)`
      ).bind(inspId, trimmed, parsed.name, JSON.stringify(parsed.files), toBase64(buf), parsed.totalSizeBytes, ts, ts).run();
      const df2 = diskFlags(parsed.totalSizeBytes, false);
      const videoCount = parsed.files.filter((f) => f.isVideo).length;
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType: "torrent",
        status: df2.exceedsRunnerDisk ? "error" : "ready",
        httpStatus: 200,
        filename: parsed.name,
        sizeBytes: parsed.totalSizeBytes,
        files: parsed.files,
        inspectionId: inspId,
        ...df2,
        message: df2.exceedsRunnerDisk ? `Torrent total exceeds ~58 GB runner max \u2014 select fewer files below!` : `Parsed ${parsed.files.length} file(s) (${videoCount} video) instantly \xB7 0 Actions min used.`,
        duplicateJob
      };
    }
    if (sourceType === "pixeldrain") {
      const mFile = trimmed.match(/pixeldrain\.(?:com|net)\/u\/([A-Za-z0-9_-]+)/);
      const mList = trimmed.match(/pixeldrain\.(?:com|net)\/l\/([A-Za-z0-9_-]+)/);
      if (mFile) {
        const r = await fetchWithTimeout(`https://pixeldrain.com/api/file/${mFile[1]}/info`, { headers: { Accept: "application/json" } });
        if (r.status === 404) {
          return { url: rawUrl, normalizedUrl: trimmed, sourceType, status: "error", httpStatus: 404, message: "Pixeldrain file not found (404)", duplicateJob };
        }
        if (r.ok) {
          const info = await r.json();
          const size = Number(info.size || 0) || null;
          const isArc2 = ARCHIVE_EXTENSIONS.has(getExt2(info.name || ""));
          const df2 = diskFlags(size, isArc2);
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType,
            status: df2.exceedsRunnerDisk ? "error" : "ready",
            httpStatus: 200,
            filename: info.name,
            contentType: info.mime_type,
            sizeBytes: size,
            acceptRanges: true,
            ...df2,
            message: df2.exceedsRunnerDisk ? "Exceeds ~58 GB runner disk cap" : "Verified via Pixeldrain API",
            duplicateJob
          };
        }
      } else if (mList) {
        const r = await fetchWithTimeout(`https://pixeldrain.com/api/list/${mList[1]}`, { headers: { Accept: "application/json" } });
        if (r.ok) {
          const data = await r.json();
          const files = (data.files || []).map((f, i) => {
            const ext = getExt2(f.name);
            return {
              id: String(i + 1),
              name: f.name,
              path: f.name,
              sizeBytes: f.size,
              isVideo: VIDEO_EXTENSIONS.has(ext),
              ext,
              directUrl: `https://pixeldrain.com/u/${f.id}`
            };
          });
          const total = files.reduce((a, b) => a + (b.sizeBytes || 0), 0);
          const df2 = diskFlags(total, false);
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType,
            status: "ready",
            httpStatus: 200,
            filename: data.title || "Pixeldrain Album",
            sizeBytes: total,
            files,
            ...df2,
            message: `Album with ${files.length} file(s) verified instantly`,
            duplicateJob
          };
        }
      }
    }
    if (sourceType === "gofile") {
      const m = trimmed.match(/gofile\.io\/d\/([A-Za-z0-9_-]+)/);
      if (m) {
        const token = gofileToken;
        if (!token) {
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType,
            status: "error",
            httpStatus: 401,
            filename: filenameFromUrl(trimmed),
            message: "Gofile /d/ folder API requires a Premium GOFILE_TOKEN. Paste direct *.gofile.io/download/... link(s) instead.",
            duplicateJob
          };
        }
        const cRes = await fetchWithTimeout(`https://api.gofile.io/contents/${m[1]}`, {
          headers: { Authorization: `Bearer ${token}`, "User-Agent": DEFAULT_UA }
        });
        const cj = await cRes.json().catch(() => ({}));
        if (cj.status === "error-notPremium" || cRes.status === 401) {
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType,
            status: "error",
            httpStatus: 401,
            filename: filenameFromUrl(trimmed),
            message: "Gofile /d/ folder listing requires a Premium plan (error-notPremium). Paste direct *.gofile.io/download/... file link(s) \u2014 your Gofile token is applied automatically.",
            duplicateJob
          };
        }
        if (cj.status === "error-notFound" || cRes.status === 404) {
          return { url: rawUrl, normalizedUrl: trimmed, sourceType, status: "error", httpStatus: 404, message: "Gofile folder not found or expired", duplicateJob };
        }
        if (cRes.ok && cj.status === "ok" && cj.data) {
          const entries = Object.values(cj.data.children || {}).filter((c) => c.type === "file");
          const files = entries.map((c, i) => {
            const name = c.name || `file_${i + 1}`;
            const ext = getExt2(name);
            return { id: String(i + 1), name, path: name, sizeBytes: Number(c.size || 0), isVideo: VIDEO_EXTENSIONS.has(ext), ext };
          });
          const total = files.reduce((a, b) => a + (b.sizeBytes || 0), 0);
          const df2 = diskFlags(total, false);
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType,
            status: files.length ? "ready" : "error",
            httpStatus: 200,
            filename: cj.data.name || `Gofile ${m[1]}`,
            sizeBytes: total,
            files,
            ...df2,
            message: files.length ? `Gofile verified: ${files.length} file(s)` : "Gofile folder is empty",
            duplicateJob
          };
        }
        return {
          url: rawUrl,
          normalizedUrl: trimmed,
          sourceType,
          status: "unverified",
          httpStatus: cRes.status,
          filename: filenameFromUrl(trimmed),
          message: `Gofile API returned ${cj.status || `HTTP ${cRes.status}`}.`,
          duplicateJob
        };
      }
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType,
        status: "error",
        filename: filenameFromUrl(trimmed),
        message: "Invalid Gofile folder URL (expected gofile.io/d/<code>).",
        duplicateJob
      };
    }
    if (sourceType === "hls" && trimmed.toLowerCase().split("?")[0].endsWith(".m3u8")) {
      const r = await fetchWithTimeout(trimmed, { headers: reqHeaders });
      if (r.status === 404 || r.status === 410) {
        return { url: rawUrl, normalizedUrl: trimmed, sourceType, status: "error", httpStatus: r.status, message: `Stream not found (HTTP ${r.status})`, duplicateJob };
      }
      if (r.ok) {
        const text = await r.text();
        if (text.includes("#EXTM3U")) {
          const parsed = parseHlsManifest(text);
          const top = parsed.variants[0];
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType: "hls",
            status: "ready",
            httpStatus: 200,
            filename: filenameFromUrl(trimmed),
            durationSec: parsed.durationSec,
            hlsVariants: parsed.variants.slice(0, 6),
            message: top ? `HLS master playlist \xB7 up to ${top.resolution} (${top.bandwidthKbps} kbps)` : parsed.durationSec ? `HLS stream verified \xB7 ~${Math.round(parsed.durationSec / 60)} min` : "Valid HLS manifest verified",
            duplicateJob
          };
        }
      }
    }
    if (sourceType === "mega") {
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType,
        status: "unverified",
        filename: "MEGA Link",
        message: "MEGA uses end-to-end encryption \u2014 runner will fetch with megadl.",
        duplicateJob
      };
    }
    if (sourceType === "ytdlp") {
      if (/(youtube\.com|youtu\.be)/i.test(trimmed)) {
        const oe = await fetchWithTimeout(`https://www.youtube.com/oembed?url=${encodeURIComponent(trimmed)}&format=json`, {}, 4e3).catch(() => null);
        if (oe && oe.ok) {
          const oj = await oe.json();
          const isPl = /[?&]list=/i.test(trimmed);
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType: "ytdlp",
            status: "ready",
            httpStatus: 200,
            filename: oj.title || "YouTube Video",
            needsRemoteInspect: isPl,
            message: isPl ? "YouTube playlist detected \u2014 use Remote Inspect to pick videos." : `Verified \xB7 ${oj.author_name || "YouTube"} (yt-dlp)`,
            duplicateJob
          };
        }
      }
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType: "ytdlp",
        status: "unverified",
        filename: filenameFromUrl(trimmed),
        needsRemoteInspect: true,
        message: "Media page (yt-dlp) \u2014 ready to dispatch, or run Remote Inspect for playlist/format list.",
        duplicateJob
      };
    }
    if (sourceType === "gdrive" || sourceType === "mediafire" || sourceType === "bunkr") {
      const r = await fetchWithTimeout(trimmed, { method: "GET", headers: { ...reqHeaders, Range: "bytes=0-2048" } }, 5e3).catch(() => null);
      if (r && (r.status === 404 || r.status === 410)) {
        return { url: rawUrl, normalizedUrl: trimmed, sourceType, status: "error", httpStatus: r.status, message: `Link appears deleted (HTTP ${r.status})`, duplicateJob };
      }
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType,
        status: r && r.ok ? "ready" : "unverified",
        httpStatus: r?.status,
        filename: filenameFromUrl(trimmed),
        message: r && r.ok ? `Reachable (${sourceType}) \u2014 runner will extract direct stream.` : `Host edge probe returned ${r?.status ?? "timeout"}; runner will retry directly.`,
        duplicateJob
      };
    }
    let probeUrl = trimmed;
    if (sourceType === "dropbox") {
      const du = new URL(trimmed);
      du.searchParams.set("dl", "1");
      probeUrl = du.toString();
    }
    let resp = await fetchWithTimeout(probeUrl, { method: "HEAD", headers: reqHeaders });
    let sizeBytes = null;
    let acceptRanges = (resp.headers.get("Accept-Ranges") || "").toLowerCase().includes("bytes");
    if (resp.status === 405 || resp.status === 403 || !resp.headers.get("Content-Length")) {
      const rGet = await fetchWithTimeout(probeUrl, {
        method: "GET",
        headers: { ...reqHeaders, Range: "bytes=0-0" }
      }).catch(() => null);
      if (rGet) {
        if (rGet.status === 206 || rGet.status === 200) {
          resp = rGet;
          const cr = rGet.headers.get("Content-Range") || "";
          const m = cr.match(/\/(\d+)$/);
          if (m) {
            sizeBytes = Number(m[1]);
            acceptRanges = true;
          }
        }
        try {
          await rGet.body?.cancel();
        } catch {
        }
      }
    }
    if (sizeBytes === null) {
      const cl = resp.headers.get("Content-Length");
      if (cl && /^\d+$/.test(cl)) sizeBytes = Number(cl);
    }
    const ctype = (resp.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    const fname = parseContentDisposition(resp.headers.get("Content-Disposition")) || filenameFromUrl(resp.url || trimmed);
    const isArc = sourceType === "archive" || ARCHIVE_EXTENSIONS.has(getExt2(fname));
    const finalType = isArc ? "archive" : sourceType;
    if (resp.status === 404 || resp.status === 410) {
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType: finalType,
        status: "error",
        httpStatus: resp.status,
        filename: fname,
        message: `File not found / expired (HTTP ${resp.status})`,
        duplicateJob
      };
    }
    if (resp.status === 401 || resp.status === 403) {
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType: finalType,
        status: "unverified",
        httpStatus: resp.status,
        filename: fname,
        message: `HTTP ${resp.status} from CF edge \u2014 may need Referer/Cookies, or runner IP may still succeed.`,
        duplicateJob
      };
    }
    if (ctype.includes("text/html")) {
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType: "ytdlp",
        status: "unverified",
        httpStatus: resp.status,
        filename: fname,
        contentType: ctype,
        needsRemoteInspect: true,
        message: "Returned HTML webpage (not direct media) \u2014 runner will try yt-dlp, or check link/cookies.",
        duplicateJob
      };
    }
    const df = diskFlags(sizeBytes, isArc);
    return {
      url: rawUrl,
      normalizedUrl: trimmed,
      sourceType: finalType,
      status: df.exceedsRunnerDisk ? "error" : resp.ok || resp.status === 206 ? "ready" : "unverified",
      httpStatus: resp.status,
      filename: fname,
      contentType: ctype || void 0,
      sizeBytes,
      acceptRanges,
      ...df,
      message: df.exceedsRunnerDisk ? "File exceeds ~58 GB maximum cleaned GitHub runner SSD!" : sizeBytes ? `Verified \xB7 ${acceptRanges ? "16x resume supported" : "single-stream"}${df.needsDiskCleanup ? " \xB7 auto disk cleanup will run" : ""}` : "Reachable (server omitted file size)",
      duplicateJob
    };
  } catch (err) {
    const msg = err instanceof Error && err.name === "AbortError" ? "Edge probe timed out (6.5s) \u2014 server slow or blocking CF; runner can still try." : `Edge probe failed \u2014 runner can still try directly.`;
    return {
      url: rawUrl,
      normalizedUrl: trimmed,
      sourceType,
      status: "unverified",
      filename: filenameFromUrl(trimmed),
      message: msg,
      duplicateJob
    };
  }
}

// functions/_lib/telegram.ts
var TG_API_BASE = "https://api.telegram.org";
var BOT_STATE_KEY = "telegram_bot_state";
var ALLOWED_USERS_KEY = "telegram_allowed_users";
var AUTH_CONFIG_KEY = "telegram_auth_config";
var AUTH_ATTEMPTS_KEY = "telegram_auth_attempts";
var ALBUM_CACHE_TTL_MS = 5 * 6e4;
var MAX_INBOX_ITEMS = 50;
var MAX_TG_FILE_BYTES = 43e8;
var MAX_ALLOWED_USERS = 100;
var AUDIO_EXTS = /* @__PURE__ */ new Set([".mp3", ".m4a", ".aac", ".flac", ".wav", ".opus", ".ogg", ".wma"]);
var BOT_COMMANDS = [
  { command: "start", description: "Open Inbox & control panel" },
  { command: "menu", description: "Refresh live control panel" },
  { command: "go", description: "Start compressing queued items" },
  { command: "album", description: "Pick or create Bunkr album (/album Name)" },
  { command: "preset", description: "Switch encoder preset" },
  { command: "tune", description: "Tune CRF, speed, res, audio, grain, runners" },
  { command: "status", description: "Live active jobs, progress, cancel & move" },
  { command: "recent", description: "Recent completed jobs & Bunkr links" },
  { command: "stats", description: "Compression savings & runner stats" },
  { command: "rename", description: "Rename queued item (/rename 1 New Name)" },
  { command: "remove", description: "Remove queued item (/remove 1)" },
  { command: "clear", description: "Clear queued inbox" },
  { command: "autostart", description: "Toggle instant auto-start for single sends" },
  { command: "sync", description: "Sync preset & album from Squash web app" },
  { command: "cleanruns", description: "Delete finished GitHub Actions runs (owner)" },
  { command: "users", description: "Manage allowed Telegram accounts (owner)" },
  { command: "help", description: "Show usage guide & shortcuts" }
];
var tableEnsured = false;
async function ensureTelegramInboxTable(env) {
  if (tableEnsured) return;
  await env.DB.batch([
    env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS telegram_inbox (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL DEFAULT 'media',
        chat_id TEXT NOT NULL,
        message_id INTEGER NOT NULL,
        media_group_id TEXT,
        file_id TEXT,
        file_unique_id TEXT,
        source_url TEXT NOT NULL,
        source_type TEXT NOT NULL DEFAULT 'telegram',
        title TEXT NOT NULL,
        custom_name TEXT,
        mime_type TEXT,
        size_bytes INTEGER,
        duration_sec REAL,
        width INTEGER,
        height INTEGER,
        inspection_id TEXT,
        is_duplicate INTEGER NOT NULL DEFAULT 0,
        duplicate_url TEXT,
        status TEXT NOT NULL DEFAULT 'queued',
        job_id TEXT,
        created_at TEXT NOT NULL
      )`
    ),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_tg_inbox_status ON telegram_inbox(status, created_at ASC)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_tg_inbox_msg ON telegram_inbox(chat_id, message_id)")
  ]);
  tableEnsured = true;
}
function constantTimeEq(a, b) {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
function escHtml(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function trunc(s, max) {
  const clean = String(s || "").trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, Math.max(1, max - 1)) + "\u2026";
}
function fmtSize(bytes) {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "?";
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  if (bytes >= 1e3) return `${Math.round(bytes / 1e3)} KB`;
  return `${bytes} B`;
}
function fmtDur(sec) {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return "";
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor(s % 3600 / 60);
  const r = s % 60;
  if (h > 0) return `${h}h${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m${String(r).padStart(2, "0")}s`;
  return `${r}s`;
}
function fmtBar(pct, width = 10) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const filled = Math.round(clamped / 100 * width);
  return "\u2588".repeat(filled) + "\u2591".repeat(Math.max(0, width - filled));
}
function getFileExt(name) {
  const base = name.split("?")[0].split("/").pop() || "";
  const idx = base.lastIndexOf(".");
  return idx >= 0 ? base.slice(idx).toLowerCase() : "";
}
function extFromMime(mime) {
  const m = (mime || "").toLowerCase();
  if (m.includes("matroska") || m.includes("mkv")) return ".mkv";
  if (m.includes("webm")) return ".webm";
  if (m.includes("quicktime")) return ".mov";
  if (m.includes("x-msvideo") || m.includes("avi")) return ".avi";
  if (m.includes("mpeg")) return ".mp4";
  if (m.includes("mp2t")) return ".ts";
  if (m.includes("flac")) return ".flac";
  if (m.includes("opus")) return ".opus";
  if (m.includes("ogg")) return ".ogg";
  if (m.includes("mp4") || m.includes("m4a")) return m.startsWith("audio/") ? ".m4a" : ".mp4";
  if (m.includes("zip")) return ".zip";
  if (m.includes("7z")) return ".7z";
  if (m.includes("rar")) return ".rar";
  return ".mp4";
}
var credsCache = null;
var allowedUsersCache = null;
async function resolveTelegramCreds(env, existingSettings) {
  if (!existingSettings && credsCache && Date.now() - credsCache.at < 6e4) {
    return { botToken: credsCache.botToken, ownerId: credsCache.ownerId, webhookSecret: credsCache.webhookSecret };
  }
  if (!existingSettings && env.TG_BOT_TOKEN && env.TG_OWNER_ID && env.TG_WEBHOOK_SECRET) {
    const out = {
      botToken: env.TG_BOT_TOKEN.trim(),
      ownerId: env.TG_OWNER_ID.trim(),
      webhookSecret: env.TG_WEBHOOK_SECRET.trim()
    };
    credsCache = { ...out, at: Date.now() };
    return out;
  }
  const settings = existingSettings || await getAppSettings(env);
  const botToken = (settings.telegramBotToken || env.TG_BOT_TOKEN || "").trim();
  const ownerId = (settings.telegramChatId || env.TG_OWNER_ID || "").trim();
  const webhookSecret = (env.TG_WEBHOOK_SECRET || "").trim();
  credsCache = { botToken, ownerId, webhookSecret, at: Date.now() };
  return { botToken, ownerId, webhookSecret };
}
async function setMessageReaction(botToken, chatId, messageId, emoji) {
  await tgApi(botToken, "setMessageReaction", {
    chat_id: chatId,
    message_id: messageId,
    reaction: [{ type: "emoji", emoji }],
    is_big: false
  }).catch(() => {
  });
}
function runBackground(hooks, task) {
  const safe = task().catch(() => {
  });
  if (hooks.waitUntil) {
    hooks.waitUntil(safe);
    return Promise.resolve();
  }
  return safe;
}
async function tgApi(botToken, method, body) {
  try {
    const res = await fetch(`${TG_API_BASE}/bot${botToken}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {})
    });
    const data = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));
    return data;
  } catch (err) {
    return { ok: false, description: err instanceof Error ? err.message : "Telegram request failed" };
  }
}
function hydrateInboxRow(r) {
  return {
    id: String(r.id),
    kind: r.kind === "url" ? "url" : "media",
    chat_id: String(r.chat_id),
    message_id: Number(r.message_id || 0),
    media_group_id: r.media_group_id ?? null,
    file_id: r.file_id ?? null,
    file_unique_id: r.file_unique_id ?? null,
    source_url: String(r.source_url),
    source_type: String(r.source_type || "telegram"),
    title: String(r.title || "Video"),
    custom_name: r.custom_name ?? null,
    mime_type: r.mime_type ?? null,
    size_bytes: r.size_bytes !== null && r.size_bytes !== void 0 ? Number(r.size_bytes) : null,
    duration_sec: r.duration_sec !== null && r.duration_sec !== void 0 ? Number(r.duration_sec) : null,
    width: r.width !== null && r.width !== void 0 ? Number(r.width) : null,
    height: r.height !== null && r.height !== void 0 ? Number(r.height) : null,
    inspection_id: r.inspection_id ?? null,
    is_duplicate: Boolean(r.is_duplicate),
    duplicate_url: r.duplicate_url ?? null,
    status: r.status === "dispatched" || r.status === "removed" ? r.status : "queued",
    job_id: r.job_id ?? null,
    created_at: String(r.created_at)
  };
}
function normalizeTelegramUserId(raw) {
  const clean = String(raw || "").trim();
  if (!/^\d{5,16}$/.test(clean)) return null;
  return clean;
}
async function listTelegramAllowedUsers(env, skipCache = false) {
  if (!skipCache && allowedUsersCache && Date.now() - allowedUsersCache.at < 15e3) {
    return allowedUsersCache.list.map((u) => ({ ...u }));
  }
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = ?").bind(ALLOWED_USERS_KEY).first();
  if (!row) {
    allowedUsersCache = { list: [], at: Date.now() };
    return [];
  }
  const raw = safeJsonParse(row.value_json, []);
  if (!Array.isArray(raw)) {
    allowedUsersCache = { list: [], at: Date.now() };
    return [];
  }
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const u = item;
    const id = normalizeTelegramUserId(String(u.id || ""));
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      label: typeof u.label === "string" && u.label.trim() ? u.label.trim().slice(0, 60) : void 0,
      username: typeof u.username === "string" && u.username.trim() ? u.username.trim().slice(0, 60) : void 0,
      firstName: typeof u.firstName === "string" && u.firstName.trim() ? u.firstName.trim().slice(0, 80) : void 0,
      addedVia: u.addedVia === "password" ? "password" : "admin",
      addedAt: typeof u.addedAt === "string" && u.addedAt ? u.addedAt : nowIso(),
      lastSeenAt: typeof u.lastSeenAt === "string" && u.lastSeenAt ? u.lastSeenAt : void 0
    });
  }
  allowedUsersCache = { list: out.map((u) => ({ ...u })), at: Date.now() };
  return out;
}
async function addTelegramAllowedUser(env, rawId, opts) {
  const id = normalizeTelegramUserId(rawId);
  const current = await listTelegramAllowedUsers(env);
  if (!id) {
    return { ok: false, error: "Enter a valid numeric Telegram User ID (5\u201316 digits).", users: current };
  }
  const { ownerId } = await resolveTelegramCreds(env);
  if (ownerId && id === ownerId) {
    return { ok: false, error: "That ID is already the permanent bot owner.", users: current };
  }
  const label = opts?.label?.trim() ? opts.label.trim().slice(0, 60) : void 0;
  const username = opts?.username?.replace(/^@+/, "").trim().slice(0, 60) || void 0;
  const firstName = opts?.firstName?.trim().slice(0, 80) || void 0;
  const now = nowIso();
  const existingIdx = current.findIndex((u) => u.id === id);
  let saved;
  if (existingIdx >= 0) {
    const prev = current[existingIdx];
    saved = {
      ...prev,
      ...label !== void 0 ? { label } : {},
      ...username ? { username } : {},
      ...firstName ? { firstName } : {},
      lastSeenAt: opts?.addedVia === "password" ? now : prev.lastSeenAt
    };
    current[existingIdx] = saved;
  } else {
    if (current.length >= MAX_ALLOWED_USERS) {
      return { ok: false, error: `Maximum of ${MAX_ALLOWED_USERS} allowed users reached.`, users: current };
    }
    saved = {
      id,
      label,
      username,
      firstName,
      addedVia: opts?.addedVia === "password" ? "password" : "admin",
      addedAt: now,
      lastSeenAt: opts?.addedVia === "password" ? now : void 0
    };
    current.push(saved);
  }
  await saveSettingKey(env, ALLOWED_USERS_KEY, current);
  allowedUsersCache = { list: current.map((u) => ({ ...u })), at: Date.now() };
  return { ok: true, user: saved, users: current };
}
async function removeTelegramAllowedUser(env, rawId) {
  const id = normalizeTelegramUserId(rawId);
  const current = await listTelegramAllowedUsers(env);
  if (!id) return { ok: false, removed: false, error: "Invalid user ID.", users: current };
  const { ownerId } = await resolveTelegramCreds(env);
  if (ownerId && id === ownerId) {
    return { ok: false, removed: false, error: "Cannot remove the primary owner account.", users: current };
  }
  const next2 = current.filter((u) => u.id !== id);
  const removed = next2.length !== current.length;
  if (removed) {
    await saveSettingKey(env, ALLOWED_USERS_KEY, next2);
    allowedUsersCache = { list: next2.map((u) => ({ ...u })), at: Date.now() };
  }
  return { ok: true, removed, users: next2 };
}
async function getTelegramAuthConfig(env) {
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = ?").bind(AUTH_CONFIG_KEY).first();
  if (!row) return { allowPasswordLogin: true };
  const parsed = safeJsonParse(row.value_json, {});
  return { allowPasswordLogin: parsed.allowPasswordLogin !== false };
}
async function setTelegramAuthConfig(env, allowPasswordLogin) {
  const next2 = { allowPasswordLogin: Boolean(allowPasswordLogin) };
  await saveSettingKey(env, AUTH_CONFIG_KEY, next2);
  return next2;
}
async function touchAllowedUserProfile(env, user, allowed) {
  const uid = String(user.id);
  const idx = allowed.findIndex((u) => u.id === uid);
  if (idx < 0) return;
  const cur = allowed[idx];
  const nextUname = user.username?.trim().slice(0, 60) || cur.username;
  const nextFirst = user.first_name?.trim().slice(0, 80) || cur.firstName;
  const lastMs = cur.lastSeenAt ? Date.parse(cur.lastSeenAt) : 0;
  const changed = nextUname !== cur.username || nextFirst !== cur.firstName;
  if (!changed && Number.isFinite(lastMs) && Date.now() - lastMs < 36e5) return;
  allowed[idx] = { ...cur, username: nextUname, firstName: nextFirst, lastSeenAt: nowIso() };
  await saveSettingKey(env, ALLOWED_USERS_KEY, allowed).catch(() => {
  });
}
function formatAllowedUserDisplay(u) {
  const name = u.label || u.firstName || (u.username ? `@${u.username}` : `ID ${u.id}`);
  const extra = u.username && !name.includes(`@${u.username}`) ? ` (@${u.username})` : "";
  return `${name}${extra}`;
}
async function listTelegramInbox(env, chatId) {
  await ensureTelegramInboxTable(env);
  const stmt = chatId ? env.DB.prepare(
    "SELECT * FROM telegram_inbox WHERE status = 'queued' AND chat_id = ? ORDER BY created_at ASC LIMIT ?"
  ).bind(String(chatId), MAX_INBOX_ITEMS) : env.DB.prepare(
    "SELECT * FROM telegram_inbox WHERE status = 'queued' ORDER BY created_at ASC LIMIT ?"
  ).bind(MAX_INBOX_ITEMS);
  const { results } = await stmt.all();
  const rows = (results || []).map(hydrateInboxRow);
  if (!chatId && rows.length > 0) {
    const [{ ownerId }, allowed] = await Promise.all([resolveTelegramCreds(env), listTelegramAllowedUsers(env)]);
    const labelMap = /* @__PURE__ */ new Map();
    for (const u of allowed) labelMap.set(u.id, formatAllowedUserDisplay(u));
    for (const r of rows) {
      if (ownerId && r.chat_id === ownerId) {
        r.sender_label = null;
      } else {
        r.sender_label = labelMap.get(r.chat_id) || `ID ${r.chat_id}`;
      }
    }
  }
  return rows;
}
async function renameTelegramInboxItem(env, id, customName, chatId) {
  await ensureTelegramInboxTable(env);
  const clean = customName.trim().slice(0, 160) || null;
  const res = chatId ? await env.DB.prepare(
    "UPDATE telegram_inbox SET custom_name = ? WHERE id = ? AND chat_id = ? AND status = 'queued'"
  ).bind(clean, id, String(chatId)).run() : await env.DB.prepare(
    "UPDATE telegram_inbox SET custom_name = ? WHERE id = ? AND status = 'queued'"
  ).bind(clean, id).run();
  return Boolean(res.meta?.changes);
}
async function removeTelegramInboxItem(env, id, chatId) {
  await ensureTelegramInboxTable(env);
  const res = chatId ? await env.DB.prepare(
    "UPDATE telegram_inbox SET status = 'removed' WHERE id = ? AND chat_id = ? AND status = 'queued'"
  ).bind(id, String(chatId)).run() : await env.DB.prepare(
    "UPDATE telegram_inbox SET status = 'removed' WHERE id = ? AND status = 'queued'"
  ).bind(id).run();
  return Boolean(res.meta?.changes);
}
async function clearTelegramInbox(env, chatId) {
  await ensureTelegramInboxTable(env);
  const res = chatId ? await env.DB.prepare("UPDATE telegram_inbox SET status = 'removed' WHERE status = 'queued' AND chat_id = ?").bind(String(chatId)).run() : await env.DB.prepare("UPDATE telegram_inbox SET status = 'removed' WHERE status = 'queued'").run();
  return Number(res.meta?.changes || 0);
}
function botStateStorageKey(chatId, isOwner = true) {
  if (isOwner || !chatId) return BOT_STATE_KEY;
  return `${BOT_STATE_KEY}:${chatId}`;
}
async function getBotState(env, chatId, isOwner = true) {
  const storageKey = botStateStorageKey(chatId, isOwner);
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = ?").bind(storageKey).first();
  if (row) {
    const p = safeJsonParse(row.value_json, {});
    return {
      stateKey: storageKey,
      presetId: p.presetId || "asmr-av1-essential",
      crfOverride: typeof p.crfOverride === "number" && Number.isFinite(p.crfOverride) ? p.crfOverride : null,
      speedOverride: typeof p.speedOverride === "string" && p.speedOverride ? p.speedOverride : null,
      audioMode: p.audioMode === "copy" || p.audioMode === "aac_192" || p.audioMode === "opus_128" ? p.audioMode : null,
      maxResOverride: p.maxResOverride === "source" || p.maxResOverride === "1080" || p.maxResOverride === "720" ? p.maxResOverride : null,
      filmGrainOverride: typeof p.filmGrainOverride === "number" && Number.isFinite(p.filmGrainOverride) ? p.filmGrainOverride : null,
      albumMode: p.albumMode === "existing" || p.albumMode === "create_new" || p.albumMode === "auto_per_batch" ? p.albumMode : "none",
      albumId: String(p.albumId || ""),
      albumName: String(p.albumName || ""),
      albumUrl: String(p.albumUrl || ""),
      newAlbumName: String(p.newAlbumName || ""),
      newAlbumPublic: Boolean(p.newAlbumPublic),
      delivery: p.delivery === "telegram" || p.delivery === "both" ? p.delivery : "bunkr",
      maxParallel: MAX_PARALLEL_RUNNERS,
      autoStart: Boolean(p.autoStart),
      awaitingInput: p.awaitingInput || null,
      panelMessageId: typeof p.panelMessageId === "number" ? p.panelMessageId : null,
      lastPanelAt: Number(p.lastPanelAt || 0),
      lastMessageId: typeof p.lastMessageId === "number" ? p.lastMessageId : null,
      albumCache: Array.isArray(p.albumCache) ? p.albumCache : [],
      albumCacheAt: Number(p.albumCacheAt || 0)
    };
  }
  if (!isOwner) {
    const initUser = {
      stateKey: storageKey,
      presetId: "asmr-av1-essential",
      crfOverride: null,
      speedOverride: null,
      audioMode: null,
      maxResOverride: null,
      filmGrainOverride: null,
      albumMode: "none",
      albumId: "",
      albumName: "",
      albumUrl: "",
      newAlbumName: "",
      newAlbumPublic: false,
      delivery: "both",
      maxParallel: MAX_PARALLEL_RUNNERS,
      autoStart: false,
      awaitingInput: null,
      panelMessageId: null,
      lastPanelAt: 0,
      lastMessageId: null,
      albumCache: [],
      albumCacheAt: 0
    };
    await saveSettingKey(env, storageKey, initUser);
    return initUser;
  }
  const comp = await getComposerState(env);
  let albumName = "";
  let albumUrl = "";
  let albumCache = [];
  let albumCacheAt = 0;
  if (comp.albumMode === "existing" && comp.albumId) {
    const list = await bunkrListAlbums(env).catch(() => []);
    if (list.length) {
      albumCache = list.map((a) => ({
        id: String(a.id),
        name: a.name,
        url: a.url,
        uploads: a.uploads,
        public: a.public
      }));
      albumCacheAt = Date.now();
      const found = albumCache.find((a) => a.id === String(comp.albumId));
      if (found) {
        albumName = found.name;
        albumUrl = found.url;
      }
    }
  }
  const init = {
    stateKey: storageKey,
    presetId: comp.presetId || "asmr-av1-essential",
    crfOverride: null,
    speedOverride: null,
    audioMode: null,
    maxResOverride: null,
    filmGrainOverride: null,
    albumMode: comp.albumMode || "none",
    albumId: String(comp.albumId || ""),
    albumName,
    albumUrl,
    newAlbumName: comp.newAlbumName || "",
    newAlbumPublic: Boolean(comp.newAlbumPublic),
    delivery: comp.config.delivery || "bunkr",
    maxParallel: MAX_PARALLEL_RUNNERS,
    autoStart: false,
    awaitingInput: null,
    panelMessageId: null,
    lastPanelAt: 0,
    lastMessageId: null,
    albumCache,
    albumCacheAt
  };
  await saveSettingKey(env, storageKey, init);
  return init;
}
async function saveBotState(env, state) {
  await saveSettingKey(env, state.stateKey || BOT_STATE_KEY, state);
}
async function getAlbumsCached(env, state, force = false) {
  if (!force && state.albumCache.length > 0 && Date.now() - state.albumCacheAt < ALBUM_CACHE_TTL_MS) {
    return state.albumCache;
  }
  const raw = await bunkrListAlbums(env);
  const mapped = raw.map((a) => ({
    id: String(a.id),
    name: a.name,
    url: a.url,
    uploads: a.uploads,
    public: a.public
  }));
  state.albumCache = mapped;
  state.albumCacheAt = Date.now();
  if (state.albumMode === "existing" && state.albumId) {
    const match = mapped.find((a) => a.id === state.albumId);
    if (match) {
      state.albumName = match.name;
      state.albumUrl = match.url;
    }
  }
  await saveBotState(env, state);
  return mapped;
}
function resolveEffectiveConfig(state, allPresets) {
  const preset = allPresets.find((p) => p.id === state.presetId) || BUILTIN_PRESETS[0];
  const cfg = { ...BASE_ENCODER_CONFIG, ...preset.config };
  let tuned = false;
  if (state.crfOverride !== null && cfg.videoCodec !== "none" && cfg.videoCodec !== "copy") {
    const maxCrf = cfg.videoCodec === "libsvtav1" ? 60 : 42;
    cfg.rateControl = "crf";
    cfg.crf = Math.max(14, Math.min(maxCrf, Math.round(state.crfOverride)));
    tuned = true;
  }
  if (state.speedOverride && cfg.videoCodec !== "none" && cfg.videoCodec !== "copy") {
    cfg.encoderPreset = state.speedOverride;
    tuned = true;
  }
  if (state.maxResOverride && cfg.videoCodec !== "none" && cfg.videoCodec !== "copy") {
    cfg.maxResolution = state.maxResOverride;
    tuned = true;
  }
  if (state.audioMode === "copy") {
    cfg.audioCodec = "copy";
    tuned = true;
  } else if (state.audioMode === "aac_192") {
    cfg.audioCodec = "aac";
    cfg.audioBitrateKbps = 192;
    tuned = true;
  } else if (state.audioMode === "opus_128") {
    cfg.audioCodec = "libopus";
    cfg.audioBitrateKbps = 128;
    tuned = true;
  }
  if (state.filmGrainOverride !== null && cfg.videoCodec === "libsvtav1") {
    cfg.av1FilmGrain = Math.max(0, Math.min(50, Math.round(state.filmGrainOverride)));
    tuned = true;
  }
  cfg.delivery = state.delivery || "bunkr";
  return { preset, config: cfg, tuned };
}
function summarizeShortConfig(cfg) {
  if (cfg.videoCodec === "none") return `Audio only \xB7 ${cfg.audioCodec} \xB7 .${cfg.container}`;
  if (cfg.videoCodec === "copy") return `Stream copy \xB7 a:${cfg.audioCodec} \xB7 .${cfg.container}`;
  const codec = cfg.videoCodec === "libsvtav1" ? "AV1" : cfg.videoCodec === "libx265" ? "HEVC" : "H.264";
  const spd = cfg.videoCodec === "libsvtav1" ? `P${cfg.encoderPreset}` : cfg.encoderPreset;
  const rate = cfg.rateControl === "crf" ? `CRF ${cfg.crf}` : cfg.rateControl === "target_mb" ? `\u2264${cfg.targetSizeMb}MB` : `${cfg.bitrateKbps}k`;
  const res = cfg.maxResolution === "source" ? "orig" : `\u2264${cfg.maxResolution}p`;
  const aud = cfg.audioCodec === "copy" ? "a:copy" : `${cfg.audioCodec.replace("lib", "").toUpperCase()} ${cfg.audioBitrateKbps}k`;
  const fg = cfg.videoCodec === "libsvtav1" && (cfg.av1FilmGrain || 0) > 0 ? ` \xB7 fg${cfg.av1FilmGrain}` : "";
  return `${codec} ${cfg.bitDepth}b \xB7 ${rate} \xB7 ${spd}${fg} \xB7 ${res} \xB7 ${aud}`;
}
function albumSummaryText(state) {
  if (state.delivery === "telegram") return "\u23ED Skipped (Telegram-only)";
  if (state.albumMode === "existing" && state.albumId) {
    return `\u{1F4C1} <b>${escHtml(state.albumName || `Album #${state.albumId}`)}</b>`;
  }
  if (state.albumMode === "create_new") {
    const vis = state.newAlbumPublic ? "Public" : "Private";
    return state.newAlbumName.trim() ? `\u{1F195} Create: <b>${escHtml(state.newAlbumName.trim())}</b> (${vis})` : `\u{1F195} Create new <i>(tap Album to name)</i>`;
  }
  if (state.albumMode === "auto_per_batch") {
    return `\u2728 Auto per batch (${state.newAlbumPublic ? "Public" : "Private"})`;
  }
  return "\u{1F6AB} No album (root)";
}
function deliveryBadge(d) {
  if (d === "telegram") return "\u{1F4E8} Telegram (\u22642 GB)";
  if (d === "both") return "\u2601\uFE0F+\u{1F4E8} Bunkr & Telegram";
  return "\u2601\uFE0F Bunkr";
}
async function dispatchTelegramInbox(env, opts) {
  await ensureTelegramInboxTable(env);
  const allQueued = await listTelegramInbox(env, opts.chatId);
  const wanted = opts.itemIds?.length ? new Set(opts.itemIds) : null;
  const items = wanted ? allQueued.filter((it) => wanted.has(it.id)) : allQueued;
  if (!items.length) {
    throw new Error("No queued Telegram inbox items to start.");
  }
  const delivery = opts.config.delivery || "bunkr";
  const needsBunkr = delivery === "bunkr" || delivery === "both";
  let albumId = null;
  let albumName = null;
  let albumUrl = null;
  let createdAlbum = null;
  if (needsBunkr) {
    const mode = opts.albumMode || "none";
    if (mode === "existing" && opts.albumId) {
      albumId = String(opts.albumId);
      albumName = opts.albumName || null;
      albumUrl = opts.albumUrl || null;
      if (!albumName || !albumUrl) {
        const list = await bunkrListAlbums(env).catch(() => []);
        const found = list.find((a) => String(a.id) === albumId);
        if (found) {
          albumName = albumName || found.name;
          albumUrl = albumUrl || found.url;
        }
      }
    } else if (mode === "create_new" || mode === "auto_per_batch") {
      const firstLabel = items[0].custom_name || items[0].title;
      const autoTitle = mode === "create_new" && opts.newAlbumName?.trim() ? opts.newAlbumName.trim() : `TG \xB7 ${firstLabel}`.slice(0, 80);
      const created = await bunkrCreateAlbum(
        env,
        autoTitle,
        "Created by Squash Video Compressor",
        Boolean(opts.newAlbumPublic)
      );
      createdAlbum = created;
      albumId = String(created.id);
      albumName = created.name;
      albumUrl = created.url;
    }
  }
  const appSettings = await getAppSettings(env);
  const batchId = items.length > 1 ? randomId("batch") : null;
  const maxParallel = Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Math.round(opts.maxParallel || MAX_PARALLEL_RUNNERS)));
  const ts = nowIso();
  const createdJobIds = [];
  const titles = [];
  for (const item of items) {
    const cleanCustom = (item.custom_name || "").trim().slice(0, 180);
    const tgMeta = item.kind === "media" ? {
      chatId: item.chat_id,
      messageId: item.message_id,
      fileId: item.file_id || void 0,
      fileUniqueId: item.file_unique_id || void 0,
      fileName: item.title,
      mimeType: item.mime_type || void 0,
      sizeBytes: item.size_bytes ?? null,
      durationSec: item.duration_sec ?? null,
      replyToMessageId: item.message_id
    } : {
      chatId: item.chat_id,
      messageId: item.message_id,
      replyToMessageId: opts.replyToMessageId || item.message_id
    };
    const itemConfig = {
      ...BASE_ENCODER_CONFIG,
      ...opts.config,
      delivery,
      ...cleanCustom ? { customName: cleanCustom } : {},
      ...tgMeta ? { tgMeta } : {}
    };
    const title = (cleanCustom || item.title || filenameFromUrl(item.source_url)).trim().slice(0, 160);
    const jobId = randomId("j");
    const hashInput = item.file_unique_id ? `tg:uniq:${item.file_unique_id}` : item.source_url;
    const urlHash = await sha256Hex(hashInput);
    await env.DB.prepare(
      `INSERT INTO jobs (id, batch_id, title, source_url, source_url_hash, source_type, status, stage_label,
       progress_pct, preset_id, preset_name, config_json, album_id, album_name, album_url,
       selected_files, inspection_id, input_size_bytes, destination, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'queued', 'Waiting for GitHub runner...', 0, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`
    ).bind(
      jobId,
      batchId,
      title,
      item.source_url,
      urlHash,
      item.source_type,
      opts.presetId || "custom",
      opts.presetName || "Custom",
      JSON.stringify(itemConfig),
      albumId,
      albumName,
      albumUrl,
      item.inspection_id || null,
      item.size_bytes ?? null,
      delivery,
      ts,
      ts
    ).run();
    const enc = await encryptPayloadAesGcm(
      {
        job_id: jobId,
        title,
        source_url: item.source_url,
        source_type: item.source_type,
        config: itemConfig,
        file_names: null,
        cookies: opts.cookies?.trim() || null,
        selected_files: null,
        inspection_id: item.inspection_id || null,
        known_size_bytes: item.size_bytes ?? null,
        album_id: albumId,
        album_name: albumName,
        album_url: albumUrl,
        delivery,
        tg_meta: tgMeta || null,
        bunkr_chunk_mb: appSettings.bunkrChunkMb || 50
      },
      env.PAYLOAD_SECRET
    );
    await env.DB.prepare("INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)").bind(jobId, "job", enc, ts).run();
    await env.DB.prepare("UPDATE telegram_inbox SET status = 'dispatched', job_id = ? WHERE id = ?").bind(jobId, item.id).run();
    createdJobIds.push(jobId);
    titles.push(title);
  }
  try {
    await dispatchCompressWorkflow(env, createdJobIds, Math.min(maxParallel, createdJobIds.length));
  } catch (err) {
    const msg = err instanceof Error ? err.message : "GitHub workflow dispatch failed";
    for (const jid of createdJobIds) {
      await env.DB.prepare(
        "UPDATE jobs SET status = 'failed', stage_label = 'Dispatch Failed', error_message = ?, updated_at = ?, completed_at = ? WHERE id = ?"
      ).bind(msg, nowIso(), nowIso(), jid).run();
      await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(jid).run();
    }
    throw new Error(msg);
  }
  if (createdAlbum && opts.rememberCreatedAlbumInBot && opts.albumMode === "create_new") {
    const st = await getBotState(env, opts.chatId, opts.isOwner !== false);
    st.albumMode = "existing";
    st.albumId = String(createdAlbum.id);
    st.albumName = createdAlbum.name;
    st.albumUrl = createdAlbum.url;
    st.newAlbumName = "";
    const entry = {
      id: String(createdAlbum.id),
      name: createdAlbum.name,
      url: createdAlbum.url,
      uploads: 0,
      public: Boolean(opts.newAlbumPublic)
    };
    st.albumCache = [entry, ...st.albumCache.filter((a) => a.id !== entry.id)];
    st.albumCacheAt = Date.now();
    await saveBotState(env, st);
  }
  return {
    jobIds: createdJobIds,
    batchId,
    album: albumId ? { id: albumId, name: albumName || `Album #${albumId}`, url: albumUrl || "" } : null,
    createdAlbum,
    titles
  };
}
async function removeDuplicateInboxItems(env, chatId) {
  await ensureTelegramInboxTable(env);
  const res = await env.DB.prepare(
    "UPDATE telegram_inbox SET status = 'removed' WHERE status = 'queued' AND chat_id = ? AND is_duplicate = 1"
  ).bind(String(chatId)).run();
  return Number(res.meta?.changes || 0);
}
async function countActiveJobs(env) {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM jobs WHERE status NOT IN ('completed','failed','cancelled')"
  ).first();
  return Number(row?.n || 0);
}
function buildMainPanel(items, state, allPresets, notice, activeJobCount = 0) {
  const { preset, config, tuned } = resolveEffectiveConfig(state, allPresets);
  const dupCount = items.filter((it) => it.is_duplicate).length;
  const lines = [];
  lines.push(`\u{1F3AC} <b>Squash Inbox</b>${items.length ? ` \xB7 <b>${items.length}</b> queued` : " \xB7 <i>empty</i>"}`);
  if (notice) lines.push(`<i>${escHtml(notice)}</i>`);
  lines.push("");
  if (items.length === 0) {
    lines.push("Forward/send any <b>video</b> (up to 2 GB free / 4 GB Premium), <b>.torrent</b>, or paste <b>URLs</b> (Gofile, Pixeldrain, yt-dlp, direct).");
    lines.push("<i>Tip: Multi-select &amp; forward as many videos as you want \u2014 Squash silently reacts \u{1F44D} (\u{1F501} on duplicates) and posts one Start panel at the bottom once your batch lands.</i>");
  } else {
    let totalBytes = 0;
    let totalEstOut = 0;
    let totalEstMin = 0;
    let haveEstCount = 0;
    const maxVisible = items.length > 10 ? 8 : 10;
    const shown = items.slice(0, maxVisible);
    shown.forEach((it, idx) => {
      const icon = it.is_duplicate ? "\u{1F501}" : it.kind === "media" ? "\u{1F4F9}" : it.source_type === "torrent" || it.source_type === "magnet" ? "\u{1F9F2}" : "\u{1F517}";
      const label = it.custom_name ? `<b>${escHtml(trunc(it.custom_name, 30))}</b> \u270F\uFE0F` : escHtml(trunc(it.title, 34));
      const metaParts = [];
      if (it.size_bytes) {
        metaParts.push(fmtSize(it.size_bytes));
        totalBytes += it.size_bytes;
      }
      if (it.duration_sec) {
        metaParts.push(fmtDur(it.duration_sec));
        totalEstOut += estimateOutputSizeBytes(config, it.duration_sec);
        totalEstMin += estimateEncodeMinutes(config, it.duration_sec, 4);
        haveEstCount++;
      }
      if (it.is_duplicate) metaParts.push("dup");
      const meta = metaParts.length ? ` <code>[${metaParts.join(" \xB7 ")}]</code>` : "";
      lines.push(`${idx + 1}. ${icon} ${label}${meta}`);
    });
    if (items.length > shown.length) {
      for (const it of items.slice(shown.length)) {
        if (it.size_bytes) totalBytes += it.size_bytes;
        if (it.duration_sec) {
          totalEstOut += estimateOutputSizeBytes(config, it.duration_sec);
          totalEstMin += estimateEncodeMinutes(config, it.duration_sec, 4);
          haveEstCount++;
        }
      }
      lines.push(`<i>\u2026and ${items.length - shown.length} more queued (tap \u270F\uFE0F Items to browse/rename)</i>`);
    }
    const totParts = [];
    if (totalBytes > 0) totParts.push(`In: <b>${fmtSize(totalBytes)}</b>`);
    if (haveEstCount > 0 && totalEstOut > 0) {
      totParts.push(`Est out: <b>~${fmtSize(totalEstOut)}</b>`);
      const effPar = Math.min(MAX_PARALLEL_RUNNERS, items.length);
      const wallEst = Math.max(1, Math.ceil(totalEstMin / Math.max(1, effPar)));
      totParts.push(`~${wallEst}m wall`);
    }
    if (dupCount > 0) totParts.push(`\u26A0\uFE0F <b>${dupCount} dup${dupCount === 1 ? "" : "s"}</b>`);
    if (totParts.length) lines.push(`
\u{1F4E6} ${totParts.join(" \xB7 ")}`);
  }
  lines.push("");
  lines.push(`\u{1F39B} <b>${escHtml(preset.name)}</b>${tuned ? " <i>(tuned)</i>" : ""}`);
  lines.push(`<code>${escHtml(summarizeShortConfig(config))}</code>`);
  lines.push(`\u{1F5C2} Album: ${albumSummaryText(state)}`);
  const overflowCount = Math.max(0, items.length - MAX_PARALLEL_RUNNERS);
  lines.push(
    `\u{1F4E4} Dest: <b>${deliveryBadge(state.delivery)}</b> \xB7 \u26A1 <b>Max (${MAX_PARALLEL_RUNNERS}) runners</b>${overflowCount > 0 ? ` <i>(+${overflowCount} auto-queued)</i>` : ""}${state.autoStart ? " \xB7 \u{1F680} <b>Auto-start ON</b>" : ""}`
  );
  const kb = [];
  if (items.length > 0) {
    const startLabel = items.length === 1 ? "\u25B6\uFE0F Start Compression (1 item)" : `\u25B6\uFE0F Start Batch (${items.length} items)`;
    kb.push([{ text: startLabel, callback_data: "p:go" }]);
    if (dupCount > 0) {
      kb.push([
        {
          text: `\u{1F9F9} Remove ${dupCount} Duplicate${dupCount === 1 ? "" : "s"}`,
          callback_data: "p:rmdups"
        }
      ]);
    }
  }
  kb.push([
    { text: "\u{1F4C1} Album", callback_data: "p:alb:0" },
    { text: "\u{1F39B} Preset", callback_data: "p:pre:0" },
    { text: "\u2699\uFE0F Tune", callback_data: "p:tune" }
  ]);
  const row3 = [
    { text: `\u{1F4E4} ${state.delivery === "both" ? "Both" : state.delivery === "telegram" ? "Telegram" : "Bunkr"}`, callback_data: "p:dest" }
  ];
  if (items.length > 0) {
    row3.push({ text: `\u270F\uFE0F Items (${items.length})`, callback_data: "p:items:0" });
    row3.push({ text: "\u{1F5D1} Clear", callback_data: items.length > 1 ? "p:clr" : "p:clr:ok" });
  } else {
    row3.push({ text: "\u{1F504} Sync Web", callback_data: "p:sync" });
  }
  kb.push(row3);
  kb.push([
    { text: activeJobCount > 0 ? `\u{1F4CA} Live Jobs (${activeJobCount})` : "\u{1F4CA} Live Jobs", callback_data: "p:stat" },
    { text: "\u{1F4DC} Recent", callback_data: "p:recent" }
  ]);
  return { text: lines.join("\n"), keyboard: kb };
}
function buildAlbumMenu(state, albums, page, errMsg) {
  const perPage = 6;
  const totalPages = Math.max(1, Math.ceil(albums.length / perPage));
  const p = Math.max(0, Math.min(totalPages - 1, page));
  const slice = albums.slice(p * perPage, (p + 1) * perPage);
  const lines = [
    "\u{1F4C1} <b>Bunkr Album Settings</b>",
    `Current: ${albumSummaryText(state)}`,
    `New album visibility: <b>${state.newAlbumPublic ? "\u{1F310} Public" : "\u{1F512} Private"}</b>`
  ];
  if (state.delivery === "telegram") {
    lines.push("<i>Note: Delivery is currently Telegram-only. Switch Dest to Bunkr or Both to upload here.</i>");
  }
  if (errMsg) lines.push(`\u26A0\uFE0F <i>${escHtml(errMsg)}</i>`);
  if (albums.length > 0) {
    lines.push(`
Pick an existing album (${albums.length} total \xB7 page ${p + 1}/${totalPages}):`);
  } else {
    lines.push("\n<i>No existing Bunkr albums found yet.</i>");
  }
  const kb = [
    [
      { text: `${state.albumMode === "none" ? "\u2713 " : ""}\u{1F6AB} No Album`, callback_data: "p:aset:none" },
      { text: `${state.albumMode === "auto_per_batch" ? "\u2713 " : ""}\u2728 Auto / Batch`, callback_data: "p:aset:auto" }
    ],
    [
      { text: `${state.albumMode === "create_new" ? "\u2713 " : ""}\u2795 New Album`, callback_data: "p:aset:new" },
      { text: state.newAlbumPublic ? "\u{1F310} New: Public" : "\u{1F512} New: Private", callback_data: "p:aset:pub" }
    ]
  ];
  for (const a of slice) {
    const active = state.albumMode === "existing" && state.albumId === a.id;
    const count = typeof a.uploads === "number" ? ` (${a.uploads})` : "";
    const vis = a.public === false ? " \u{1F512}" : "";
    kb.push([
      {
        text: `${active ? "\u2713 " : "\u{1F4C1} "}${trunc(a.name, 34)}${count}${vis}`,
        callback_data: `p:aset:id:${a.id}`
      }
    ]);
  }
  if (totalPages > 1) {
    const nav = [];
    if (p > 0) nav.push({ text: "\u25C0 Prev", callback_data: `p:alb:${p - 1}` });
    nav.push({ text: `${p + 1}/${totalPages}`, callback_data: `p:alb:${p}` });
    if (p < totalPages - 1) nav.push({ text: "Next \u25B6", callback_data: `p:alb:${p + 1}` });
    kb.push(nav);
  }
  kb.push([
    { text: "\u{1F504} Refresh List", callback_data: "p:albref" },
    { text: "\u2B05 Back to Inbox", callback_data: "p:main" }
  ]);
  return { text: lines.join("\n"), keyboard: kb };
}
function buildPresetMenu(state, allPresets, page) {
  const perPage = 6;
  const totalPages = Math.max(1, Math.ceil(allPresets.length / perPage));
  const p = Math.max(0, Math.min(totalPages - 1, page));
  const slice = allPresets.slice(p * perPage, (p + 1) * perPage);
  const current = allPresets.find((x) => x.id === state.presetId) || BUILTIN_PRESETS[0];
  const lines = [
    "\u{1F39B} <b>Encoder Preset</b>",
    `Active: <b>${escHtml(current.name)}</b>`,
    `<i>${escHtml(current.description)}</i>`,
    "\nSelecting a preset resets manual /tune overrides."
  ];
  const kb = [];
  for (let i = 0; i < slice.length; i++) {
    const pr = slice[i];
    const absIdx = p * perPage + i;
    const isSel = pr.id === state.presetId;
    const cb = pr.id.length <= 48 ? `p:pset:${pr.id}` : `p:pseti:${absIdx}`;
    kb.push([
      {
        text: `${isSel ? "\u2713 " : ""}${trunc(pr.name, 26)} \xB7 ${pr.estLabel || pr.badge}`,
        callback_data: cb
      }
    ]);
  }
  if (totalPages > 1) {
    const nav = [];
    if (p > 0) nav.push({ text: "\u25C0 Prev", callback_data: `p:pre:${p - 1}` });
    nav.push({ text: `${p + 1}/${totalPages}`, callback_data: `p:pre:${p}` });
    if (p < totalPages - 1) nav.push({ text: "Next \u25B6", callback_data: `p:pre:${p + 1}` });
    kb.push(nav);
  }
  kb.push([
    { text: "\u2699\uFE0F Tune Settings", callback_data: "p:tune" },
    { text: "\u2B05 Back to Inbox", callback_data: "p:main" }
  ]);
  return { text: lines.join("\n"), keyboard: kb };
}
function buildTuneMenu(state, allPresets) {
  const { preset, config, tuned } = resolveEffectiveConfig(state, allPresets);
  const isAv1 = config.videoCodec === "libsvtav1";
  const hasVideoEnc = config.videoCodec !== "none" && config.videoCodec !== "copy";
  const lines = [
    "\u2699\uFE0F <b>Quick Encoder Tuning</b>",
    `Base preset: <b>${escHtml(preset.name)}</b>${tuned ? " <i>(overrides active)</i>" : ""}`,
    `<code>${escHtml(summarizeShortConfig(config))}</code>`,
    "",
    `\u26A1 Parallel runners: <b>Max 100% (${MAX_PARALLEL_RUNNERS})</b> <i>(overflow auto-queued)</i>`,
    `\u{1F680} Auto-start single sends: <b>${state.autoStart ? "ON" : "OFF"}</b>`,
    "<i>Lower CRF = sharper & bigger. Higher CRF = smaller.</i>"
  ];
  const kb = [];
  if (hasVideoEnc) {
    kb.push([
      { text: "\u22124", callback_data: "p:tc:-4" },
      { text: "\u22122", callback_data: "p:tc:-2" },
      { text: `CRF ${config.crf} \u270F\uFE0F`, callback_data: "p:tcin" },
      { text: "+2", callback_data: "p:tc:2" },
      { text: "+4", callback_data: "p:tc:4" }
    ]);
    const speeds = isAv1 ? ["4", "5", "6", "8"] : ["slow", "medium", "fast", "veryfast"];
    kb.push(
      speeds.map((sp) => ({
        text: `${String(config.encoderPreset) === sp ? "\u2713 " : ""}${isAv1 ? `P${sp}` : sp}`,
        callback_data: `p:tsp:${sp}`
      }))
    );
    kb.push(
      ["source", "1080", "720"].map((r) => ({
        text: `${config.maxResolution === r ? "\u2713 " : ""}${r === "source" ? "Orig res" : `\u2264${r}p`}`,
        callback_data: `p:tres:${r}`
      }))
    );
  }
  kb.push([
    { text: `${config.audioCodec === "copy" ? "\u2713 " : ""}\u{1F50A} Copy`, callback_data: "p:ta:copy" },
    { text: `${config.audioCodec === "aac" && config.audioBitrateKbps === 192 ? "\u2713 " : ""}AAC 192k`, callback_data: "p:ta:aac_192" },
    { text: `${config.audioCodec === "libopus" && config.audioBitrateKbps === 128 ? "\u2713 " : ""}Opus 128k`, callback_data: "p:ta:opus_128" }
  ]);
  if (isAv1) {
    const fgNow = Number(config.av1FilmGrain || 0);
    kb.push(
      [0, 4, 6, 8, 12].map((fg) => ({
        text: `${fgNow === fg ? "\u2713 " : ""}${fg === 0 ? "Grain Off" : `fg${fg}`}`,
        callback_data: `p:tfg:${fg}`
      }))
    );
  }
  kb.push([
    { text: `\u{1F680} Auto-start: ${state.autoStart ? "ON" : "OFF"}`, callback_data: "p:tauto" },
    ...tuned ? [{ text: "\u21A9 Reset overrides", callback_data: "p:trst" }] : []
  ]);
  kb.push([{ text: "\u2B05 Back to Inbox", callback_data: "p:main" }]);
  return { text: lines.join("\n"), keyboard: kb };
}
function buildDeliveryMenu(state) {
  const lines = [
    "\u{1F4E4} <b>Output Delivery Destination</b>",
    `Current: <b>${deliveryBadge(state.delivery)}</b>`,
    "",
    "\u2022 <b>\u2601\uFE0F Bunkr only</b> \u2014 Uploads to your selected Bunkr album and replies here with the link.",
    "\u2022 <b>\u{1F4E8} Telegram only</b> \u2014 Uploads the compressed video straight into this chat (up to 2 GB, with inline preview & thumbnail).",
    "\u2022 <b>\u2601\uFE0F+\u{1F4E8} Both</b> \u2014 Uploads to Bunkr AND sends the compressed video back here."
  ];
  return {
    text: lines.join("\n"),
    keyboard: [
      [{ text: `${state.delivery === "bunkr" ? "\u2713 " : ""}\u2601\uFE0F Bunkr only`, callback_data: "p:dset:bunkr" }],
      [{ text: `${state.delivery === "telegram" ? "\u2713 " : ""}\u{1F4E8} Telegram only (\u22642 GB)`, callback_data: "p:dset:telegram" }],
      [{ text: `${state.delivery === "both" ? "\u2713 " : ""}\u2601\uFE0F+\u{1F4E8} Both Bunkr & Telegram`, callback_data: "p:dset:both" }],
      [{ text: "\u2B05 Back to Inbox", callback_data: "p:main" }]
    ]
  };
}
function buildItemsMenu(items, page) {
  const perPage = 4;
  const totalPages = Math.max(1, Math.ceil(items.length / perPage));
  const p = Math.max(0, Math.min(totalPages - 1, page));
  const slice = items.slice(p * perPage, (p + 1) * perPage);
  const lines = [`\u270F\uFE0F <b>Manage Queued Items</b> (${items.length} total \xB7 page ${p + 1}/${totalPages})`, ""];
  if (!slice.length) {
    lines.push("<i>Inbox is empty.</i>");
  } else {
    slice.forEach((it, idx) => {
      const n = p * perPage + idx + 1;
      lines.push(
        `<b>${n}.</b> ${escHtml(trunc(it.title, 44))}${it.size_bytes ? ` <code>[${fmtSize(it.size_bytes)}]</code>` : ""}` + (it.custom_name ? `
   \u21B3 Rename: <b>${escHtml(trunc(it.custom_name, 42))}</b>` : "") + (it.is_duplicate ? `
   \u21B3 \u26A0\uFE0F Already compressed before` : "")
      );
    });
  }
  lines.push("\n<i>Tip: You can also reply directly to any video message to rename it.</i>");
  const kb = [];
  slice.forEach((it, idx) => {
    const n = p * perPage + idx + 1;
    kb.push([
      { text: `\u270F\uFE0F Rename #${n}`, callback_data: `p:ren:${it.id}` },
      { text: `\u26A1 Run #${n}`, callback_data: `p:run1:${it.id}` },
      { text: `\u274C #${n}`, callback_data: `p:rm:${it.id}` }
    ]);
  });
  if (totalPages > 1) {
    const nav = [];
    if (p > 0) nav.push({ text: "\u25C0 Prev", callback_data: `p:items:${p - 1}` });
    nav.push({ text: `${p + 1}/${totalPages}`, callback_data: `p:items:${p}` });
    if (p < totalPages - 1) nav.push({ text: "Next \u25B6", callback_data: `p:items:${p + 1}` });
    kb.push(nav);
  }
  kb.push([
    ...items.length > 0 ? [{ text: "\u{1F5D1} Clear All", callback_data: "p:clr" }] : [],
    { text: "\u2B05 Back to Inbox", callback_data: "p:main" }
  ]);
  return { text: lines.join("\n"), keyboard: kb };
}
async function buildStatusView(env) {
  const { results: allActive } = await env.DB.prepare(
    `SELECT id, title, status, stage_label, progress_pct, speed_text, eta_sec, album_name, input_size_bytes
     FROM jobs
     WHERE status NOT IN ('completed','failed','cancelled')
     ORDER BY progress_pct DESC, created_at ASC LIMIT 60`
  ).all();
  const { results: recentFailed } = await env.DB.prepare(
    `SELECT id, title, error_message, completed_at
     FROM jobs
     WHERE status = 'failed'
     ORDER BY updated_at DESC LIMIT 3`
  ).all();
  const active = allActive || [];
  const hhmmss = (/* @__PURE__ */ new Date()).toISOString().slice(11, 19);
  const lines = [`\u{1F4CA} <b>Live Squash Status</b> \xB7 <code>${hhmmss} UTC</code>`, ""];
  const kb = [];
  if (!active.length) {
    lines.push("\u2705 <i>No active jobs running right now.</i>");
  } else {
    let nUp = 0;
    let nEnc = 0;
    let nDl = 0;
    let nWait = 0;
    for (const j of active) {
      const st = String(j.status || "");
      const lbl = String(j.stage_label || "").toLowerCase();
      if (st === "uploading") nUp++;
      else if (st === "encoding" || st === "splitting" || st === "probing") nEnc++;
      else if (st === "downloading" && !lbl.includes("waiting")) nDl++;
      else nWait++;
    }
    const pills = [
      nUp ? `\u2601\uFE0F ${nUp} uploading` : "",
      nEnc ? `\u{1F3AC} ${nEnc} encoding` : "",
      nDl ? `\u2B07\uFE0F ${nDl} downloading` : "",
      nWait ? `\u23F3 ${nWait} waiting` : ""
    ].filter(Boolean);
    lines.push(`<b>\u26A1 ${active.length} Active</b>${pills.length ? ` \xB7 ${pills.join(" \xB7 ")}` : ""}`);
    const stageRank = (j) => {
      const st = String(j.status || "");
      const lbl = String(j.stage_label || "").toLowerCase();
      if (st === "uploading") return 5;
      if (st === "encoding" || st === "splitting") return 4;
      if (st === "probing") return 3;
      if (st === "downloading" && !lbl.includes("waiting")) return 2;
      return 1;
    };
    const sorted = [...active].sort((a, b) => stageRank(b) - stageRank(a) || Number(b.progress_pct || 0) - Number(a.progress_pct || 0));
    const shown = sorted.slice(0, 8);
    for (const j of shown) {
      const pct = Number(j.progress_pct || 0);
      const lbl = String(j.stage_label || "");
      const shortStage = lbl.toLowerCase().includes("waiting") ? "waiting slot" : String(j.status);
      const spd = j.speed_text ? ` \xB7 ${j.speed_text}` : "";
      const eta = j.eta_sec ? ` \xB7 ETA ${fmtDur(Number(j.eta_sec))}` : "";
      const alb = j.album_name ? ` \xB7 \u{1F4C1} ${escHtml(trunc(String(j.album_name), 18))}` : "";
      lines.push(
        `\u2022 <b>${escHtml(trunc(String(j.title), 34))}</b>
  <code>[${fmtBar(pct)}] ${pct.toFixed(0)}%</code> ${escHtml(shortStage)}${escHtml(spd)}${escHtml(eta)}${alb}`
      );
      const jid = String(j.id);
      if (kb.length < 3) {
        kb.push([
          { text: `\u{1F4C1} Move: ${trunc(String(j.title), 14)}`, callback_data: `p:move:${jid}:0` },
          { text: "\u{1F6D1} Cancel", callback_data: `p:cancel:${jid}` }
        ]);
      }
    }
    if (sorted.length > shown.length) {
      lines.push(`<i>\u2026and ${sorted.length - shown.length} more active/waiting</i>`);
    }
    if (active.length > 1) {
      kb.push([
        { text: `\u{1F4C1} Move All (${active.length}) Album`, callback_data: "p:moveall:0" },
        { text: `\u{1F6D1} Cancel All (${active.length})`, callback_data: "p:canall" }
      ]);
    }
  }
  if (recentFailed?.length) {
    lines.push("\n<b>Recent Failed:</b>");
    for (const f of recentFailed) {
      lines.push(
        `\u2022 \u274C <b>${escHtml(trunc(String(f.title), 34))}</b> \u2014 <i>${escHtml(trunc(String(f.error_message || "error"), 65))}</i>`
      );
      kb.push([{ text: `\u{1F501} Retry: ${trunc(String(f.title), 26)}`, callback_data: `retry:${String(f.id)}` }]);
    }
  }
  kb.push([
    { text: "\u{1F504} Refresh", callback_data: "p:stat" },
    { text: "\u{1F9F9} Clean GH Runs", callback_data: "p:clean" },
    { text: "\u2B05 Inbox", callback_data: "p:main" }
  ]);
  return { text: lines.join("\n"), keyboard: kb };
}
async function buildRecentView(env) {
  const { results } = await env.DB.prepare(
    `SELECT j.id, j.title, j.input_size_bytes, j.output_size_bytes, j.album_name, j.album_url, j.destination,
            (SELECT url FROM job_files WHERE job_id = j.id ORDER BY part_index ASC LIMIT 1) AS first_url
     FROM jobs j
     WHERE j.status = 'completed'
     ORDER BY j.completed_at DESC LIMIT 8`
  ).all();
  const settings = await getAppSettings(env);
  const stats = await getDashboardStats(env, settings.monthlyMinuteBudget);
  const lines = [
    `\u{1F4DC} <b>Recent Completed</b> \xB7 Total saved: <b>${fmtSize(stats.totalSavedBytes)}</b> (${stats.savedPct}%)`,
    ""
  ];
  if (!results?.length) {
    lines.push("<i>No completed jobs yet.</i>");
  } else {
    results.forEach((r, i) => {
      const inp = Number(r.input_size_bytes || 0);
      const out = Number(r.output_size_bytes || 0);
      const pct = inp > 0 && out > 0 ? ` (\u2212${((inp - out) / inp * 100).toFixed(0)}%)` : "";
      const url = String(r.first_url || r.album_url || "");
      const hasHttp = /^https?:\/\//i.test(url);
      const titleHtml = hasHttp ? `<a href="${escHtml(url)}">${escHtml(trunc(String(r.title), 36))}</a>` : escHtml(trunc(String(r.title), 36));
      const destTag = r.destination === "telegram" ? " \u{1F4E8}" : r.destination === "both" ? " \u2601\uFE0F\u{1F4E8}" : "";
      lines.push(`${i + 1}. ${titleHtml}${destTag}
   <code>${fmtSize(inp)} \u2192 ${fmtSize(out)}${pct}</code>`);
    });
  }
  return {
    text: lines.join("\n"),
    keyboard: [
      [
        { text: "\u{1F4CA} Live Jobs", callback_data: "p:stat" },
        { text: "\u2B05 Inbox", callback_data: "p:main" }
      ]
    ]
  };
}
function panelTrackKey(chatId) {
  return `telegram_panel:${chatId}`;
}
async function clearTrackedPanel(env, chatId) {
  const key = panelTrackKey(chatId);
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = ?").bind(key).first();
  const prev = row ? safeJsonParse(row.value_json, {}).panelMessageId ?? null : null;
  await env.DB.prepare("DELETE FROM settings WHERE key = ?").bind(key).run();
  return typeof prev === "number" && prev > 0 ? prev : null;
}
async function claimLatestPanel(env, chatId, newPanelId, fallbackPrevId) {
  const key = panelTrackKey(chatId);
  await env.DB.prepare(
    `INSERT OR IGNORE INTO settings (key, value_json, updated_at) VALUES (?, '{"panelMessageId":0}', datetime('now'))`
  ).bind(key).run();
  const toDelete = /* @__PURE__ */ new Set();
  for (let attempt = 0; attempt < 6; attempt++) {
    const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = ?").bind(key).first();
    const curId = Number(safeJsonParse(row?.value_json, {}).panelMessageId || 0);
    if (curId >= newPanelId) {
      return { kept: false, toDelete: [newPanelId] };
    }
    const upd = await env.DB.prepare(
      `UPDATE settings SET value_json = ?, updated_at = ?
       WHERE key = ? AND CAST(COALESCE(json_extract(value_json, '$.panelMessageId'), 0) AS INTEGER) = ?`
    ).bind(JSON.stringify({ panelMessageId: newPanelId }), nowIso(), key, curId).run();
    if (Number(upd.meta?.changes || 0) > 0) {
      if (curId > 0 && curId !== newPanelId) toDelete.add(curId);
      if (fallbackPrevId && fallbackPrevId > 0 && fallbackPrevId !== newPanelId) toDelete.add(fallbackPrevId);
      return { kept: true, toDelete: Array.from(toDelete) };
    }
  }
  return { kept: false, toDelete: [newPanelId] };
}
async function waitForBurstQuiet(env, chatId, myMessageId, opts) {
  const initialMs = opts.isBurstHint ? 1700 : 900;
  const requiredQuietMs = opts.isBurstHint ? 2100 : 900;
  await new Promise((r) => setTimeout(r, initialMs));
  for (let pass = 0; pass < 4; pass++) {
    const row = await env.DB.prepare(
      "SELECT MAX(message_id) AS max_mid, MAX(created_at) AS max_ts, COUNT(*) AS cnt FROM telegram_inbox WHERE chat_id = ? AND status = 'queued'"
    ).bind(chatId).first();
    const maxMid = Number(row?.max_mid || 0);
    if (opts.checkMaxAgainstSelf !== false && maxMid > myMessageId) {
      return true;
    }
    const cnt = Number(row?.cnt || 0);
    const quietNeed = cnt >= 2 || opts.isBurstHint ? Math.max(requiredQuietMs, 2e3) : requiredQuietMs;
    const latestMs = row?.max_ts ? Date.parse(row.max_ts) : 0;
    const elapsed = latestMs ? Date.now() - latestMs : quietNeed;
    if (elapsed >= quietNeed) {
      return false;
    }
    const waitMore = Math.max(250, Math.min(1800, quietNeed - elapsed + 150));
    await new Promise((r) => setTimeout(r, waitMore));
  }
  const last = await env.DB.prepare(
    "SELECT MAX(message_id) AS max_mid FROM telegram_inbox WHERE chat_id = ? AND status = 'queued'"
  ).bind(chatId).first();
  return opts.checkMaxAgainstSelf !== false && Number(last?.max_mid || 0) > myMessageId;
}
async function showOrEditPanel(env, botToken, chatId, state, view, opts) {
  const payloadBase = {
    chat_id: chatId,
    text: view.text.slice(0, 4050),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: { inline_keyboard: view.keyboard }
  };
  const targetEditId = opts?.editMessageId ?? (!opts?.forceNew ? state.panelMessageId : null);
  if (targetEditId) {
    const edited = await tgApi(botToken, "editMessageText", {
      ...payloadBase,
      message_id: targetEditId
    });
    if (edited.ok || edited.description && edited.description.toLowerCase().includes("not modified")) {
      state.panelMessageId = targetEditId;
      state.lastPanelAt = Date.now();
      await saveBotState(env, state);
      await saveSettingKey(env, panelTrackKey(chatId), { panelMessageId: targetEditId }).catch(() => {
      });
      return;
    }
  }
  const fallbackPrevId = state.panelMessageId;
  const sent = await tgApi(botToken, "sendMessage", {
    ...payloadBase,
    ...opts?.silent ? { disable_notification: true } : {}
  });
  if (sent.ok && sent.result?.message_id) {
    const newId = sent.result.message_id;
    const claim = await claimLatestPanel(env, chatId, newId, fallbackPrevId);
    if (claim.kept) {
      state.panelMessageId = newId;
      state.lastPanelAt = Date.now();
      await saveBotState(env, state);
    }
    for (const delId of claim.toDelete) {
      await tgApi(botToken, "deleteMessage", { chat_id: chatId, message_id: delId }).catch(() => {
      });
    }
  }
}
function extractMediaFromMessage(msg) {
  if (msg.video) {
    const fn = msg.video.file_name || `tg_video_${msg.message_id}${extFromMime(msg.video.mime_type)}`;
    return { media: msg.video, mediaKind: "video", isTorrent: false, isSupported: true, fileName: fn };
  }
  if (msg.animation) {
    const fn = msg.animation.file_name || `tg_anim_${msg.message_id}${extFromMime(msg.animation.mime_type)}`;
    return { media: msg.animation, mediaKind: "animation", isTorrent: false, isSupported: true, fileName: fn };
  }
  if (msg.audio) {
    const fn = msg.audio.file_name || `tg_audio_${msg.message_id}${extFromMime(msg.audio.mime_type)}`;
    return { media: msg.audio, mediaKind: "audio", isTorrent: false, isSupported: true, fileName: fn };
  }
  if (msg.document) {
    const rawName = msg.document.file_name || `tg_file_${msg.message_id}${extFromMime(msg.document.mime_type)}`;
    const ext = getFileExt(rawName);
    const mime = (msg.document.mime_type || "").toLowerCase();
    if (ext === ".torrent" || mime === "application/x-bittorrent") {
      return { media: msg.document, mediaKind: "document", isTorrent: true, isSupported: true, fileName: rawName };
    }
    const isVid = mime.startsWith("video/") || VIDEO_EXTENSIONS.has(ext);
    const isArc = ARCHIVE_EXTENSIONS.has(ext) || rawName.toLowerCase().endsWith(".tar.gz");
    const isAud = mime.startsWith("audio/") || AUDIO_EXTS.has(ext);
    return {
      media: msg.document,
      mediaKind: "document",
      isTorrent: false,
      isSupported: isVid || isArc || isAud,
      fileName: rawName
    };
  }
  return null;
}
function extractUrlsWithNames(text) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const pipeIdx = line.indexOf("|");
    if (pipeIdx > 8) {
      const left = line.slice(0, pipeIdx).trim();
      const right = line.slice(pipeIdx + 1).trim();
      if ((left.startsWith("magnet:?") || isAllowedHttpUrl(left)) && !seen.has(left)) {
        seen.add(left);
        out.push({ url: left, customName: right ? right.slice(0, 140) : null });
        continue;
      }
    }
    const matches = line.match(/(?:https?:\/\/[^\s<>"{}|\\^`[\]]+|magnet:\?[^\s]+)/gi);
    if (matches) {
      for (const m of matches) {
        const cleaned = m.replace(/[),.;]+$/, "");
        if ((cleaned.startsWith("magnet:?") || isAllowedHttpUrl(cleaned)) && !seen.has(cleaned)) {
          seen.add(cleaned);
          out.push({ url: cleaned, customName: null });
        }
      }
    }
  }
  return out.slice(0, 25);
}
async function checkDuplicate(env, hashInput) {
  const hash = await sha256Hex(hashInput);
  const existing = await env.DB.prepare(
    `SELECT j.album_url,
            (SELECT url FROM job_files WHERE job_id = j.id ORDER BY part_index ASC LIMIT 1) AS first_url
     FROM jobs j
     WHERE j.source_url_hash = ? AND j.status = 'completed'
     ORDER BY j.completed_at DESC LIMIT 1`
  ).bind(hash).first();
  if (existing) {
    return { isDup: true, url: existing.first_url || existing.album_url || null };
  }
  return { isDup: false, url: null };
}
async function buildUsersView(env, realOwnerId) {
  const [users, authCfg] = await Promise.all([listTelegramAllowedUsers(env), getTelegramAuthConfig(env)]);
  const lines = [
    "\u{1F465} <b>Allowed Telegram Accounts</b>",
    `Password unlock in bot DM: <b>${authCfg.allowPasswordLogin ? "\u{1F513} ON" : "\u{1F512} OFF"}</b>`,
    "",
    `\u2022 <b>Owner:</b> <code>${escHtml(realOwnerId)}</code> <i>(permanent)</i>`
  ];
  const kb = [];
  if (!users.length) {
    lines.push("<i>No extra accounts added yet. Send the Squash password from another account, or add a User ID in Settings.</i>");
  } else {
    for (const u of users) {
      const via = u.addedVia === "password" ? "password" : "admin";
      lines.push(`\u2022 <b>${escHtml(formatAllowedUserDisplay(u))}</b> \xB7 <code>${escHtml(u.id)}</code> <i>(${via})</i>`);
      if (kb.length < 12) {
        kb.push([{ text: `\u{1F6AB} Revoke ${trunc(formatAllowedUserDisplay(u), 24)}`, callback_data: `u:rev:${u.id}` }]);
      }
    }
  }
  kb.push([
    {
      text: authCfg.allowPasswordLogin ? "\u{1F512} Disable Password Login" : "\u{1F513} Enable Password Login",
      callback_data: "u:pw"
    }
  ]);
  kb.push([{ text: "\u2B05 Back to Inbox", callback_data: "p:main" }]);
  return { text: lines.join("\n"), keyboard: kb };
}
async function getAuthAttempts(env) {
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = ?").bind(AUTH_ATTEMPTS_KEY).first();
  if (!row) return {};
  return safeJsonParse(row.value_json, {});
}
async function saveAuthAttempts(env, map) {
  const now = Date.now();
  const pruned = {};
  for (const [k, v] of Object.entries(map)) {
    if (v && (v.lockedUntil > now || v.count > 0)) {
      pruned[k] = v;
    }
  }
  const keys = Object.keys(pruned);
  if (keys.length > 200) {
    for (const k of keys.slice(0, keys.length - 200)) delete pruned[k];
  }
  await saveSettingKey(env, AUTH_ATTEMPTS_KEY, pruned);
}
async function handleUnauthorizedDm(env, botToken, realOwnerId, msg, hooks) {
  if (!msg.from || msg.from.is_bot) return;
  const uid = String(msg.from.id);
  const text = (msg.text || "").trim();
  const authCfg = await getTelegramAuthConfig(env);
  if (!authCfg.allowPasswordLogin) {
    if (text.startsWith("/start")) {
      await tgApi(botToken, "sendMessage", {
        chat_id: uid,
        text: `\u{1F512} <b>Private Squash Bot</b>
Password unlock is disabled. Share your Telegram User ID with the owner to request access:
<code>${escHtml(uid)}</code>`,
        parse_mode: "HTML"
      });
    }
    return;
  }
  const attempts = await getAuthAttempts(env);
  const rec = attempts[uid] || { count: 0, lockedUntil: 0 };
  const now = Date.now();
  if (rec.lockedUntil > now) {
    return;
  }
  if (!text || text.startsWith("/")) {
    await tgApi(botToken, "sendMessage", {
      chat_id: uid,
      text: [
        "\u{1F512} <b>Private Squash Bot</b>",
        "",
        "Send the <b>Squash password</b> to unlock permanent access for this account.",
        "",
        `<i>Or send this User ID to the owner so they can add you in Settings:</i>
<code>${escHtml(uid)}</code>`
      ].join("\n"),
      parse_mode: "HTML"
    });
    return;
  }
  await tgApi(botToken, "deleteMessage", { chat_id: uid, message_id: msg.message_id }).catch(() => {
  });
  const ok = env.APP_PASSWORD_HASH ? await verifyPassword(text, env.APP_PASSWORD_HASH) : false;
  if (!ok) {
    await new Promise((r) => setTimeout(r, 450));
    const nextCount = rec.count + 1;
    let lockedUntil = 0;
    let reply = "";
    if (nextCount >= 10) {
      lockedUntil = now + 24 * 60 * 6e4;
      reply = "\u{1F6AB} Too many wrong passwords. Locked for 24 hours.";
    } else if (nextCount >= 5) {
      lockedUntil = now + 30 * 6e4;
      reply = "\u{1F6AB} Too many wrong passwords. Locked for 30 minutes.";
    } else {
      const left = 5 - nextCount;
      reply = `\u274C Incorrect password. <b>${left}</b> attempt${left === 1 ? "" : "s"} left before cooldown.`;
    }
    attempts[uid] = { count: nextCount, lockedUntil };
    await saveAuthAttempts(env, attempts);
    await tgApi(botToken, "sendMessage", { chat_id: uid, text: reply, parse_mode: "HTML" });
    return;
  }
  if (attempts[uid]) {
    delete attempts[uid];
    await saveAuthAttempts(env, attempts);
  }
  await addTelegramAllowedUser(env, uid, {
    username: msg.from.username,
    firstName: msg.from.first_name,
    addedVia: "password"
  });
  const whoParts = [
    msg.from.first_name ? escHtml(msg.from.first_name) : "Telegram user",
    msg.from.username ? `(@${escHtml(msg.from.username)})` : ""
  ].filter(Boolean);
  await tgApi(botToken, "sendMessage", {
    chat_id: realOwnerId,
    text: `\u{1F513} <b>New Telegram account unlocked Squash</b>
\u2022 ${whoParts.join(" ")}
\u2022 ID: <code>${escHtml(uid)}</code>
\u2022 Method: password`,
    parse_mode: "HTML",
    reply_markup: {
      inline_keyboard: [
        [
          { text: "\u{1F6AB} Revoke Access", callback_data: `u:rev:${uid}` },
          { text: "\u{1F465} View Users", callback_data: "u:list" }
        ]
      ]
    }
  }).catch(() => {
  });
  const state = await getBotState(env, uid, false);
  const customPresets = await hooks.listCustomPresets(env);
  const allPresets = [...BUILTIN_PRESETS, ...customPresets];
  const items = await listTelegramInbox(env, uid);
  const view = buildMainPanel(items, state, allPresets, "\u2705 Unlocked! You now have permanent access to Squash Bot.");
  await showOrEditPanel(env, botToken, uid, state, view, { forceNew: true });
}
async function handleTelegramWebhook(env, request, hooks) {
  const { botToken, ownerId, webhookSecret } = await resolveTelegramCreds(env);
  if (!botToken || !ownerId || !webhookSecret) {
    return new Response(JSON.stringify({ ok: false, error: "Telegram bot not configured" }), {
      status: 503,
      headers: { "Content-Type": "application/json" }
    });
  }
  const gotSecret = (request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "").trim();
  if (!constantTimeEq(gotSecret, webhookSecret)) {
    return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" }
    });
  }
  let update;
  try {
    update = await request.json();
  } catch {
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  await ensureTelegramInboxTable(env);
  let activeChatId = ownerId;
  try {
    if (update.callback_query) {
      const cq = update.callback_query;
      if (cq.message?.chat?.type !== "private" || !cq.from || cq.from.is_bot) {
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      const senderId = String(cq.from.id);
      if (String(cq.message.chat.id) !== senderId) {
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      const isOwner = senderId === ownerId;
      let isAllowed = isOwner;
      if (!isOwner) {
        const allowed = await listTelegramAllowedUsers(env);
        isAllowed = allowed.some((u) => u.id === senderId);
        if (isAllowed) await touchAllowedUserProfile(env, cq.from, allowed);
      }
      if (!isAllowed) {
        const authCfg = await getTelegramAuthConfig(env);
        if (authCfg.allowPasswordLogin) {
          await tgApi(botToken, "answerCallbackQuery", {
            callback_query_id: cq.id,
            text: "\u{1F512} Send /start and enter the Squash password first.",
            show_alert: true
          });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      activeChatId = senderId;
      await handleCallback(env, botToken, senderId, cq, hooks, isOwner, ownerId);
    } else if (update.message) {
      const msg = update.message;
      if (msg.chat?.type !== "private" || !msg.from || msg.from.is_bot) {
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      const senderId = String(msg.from.id);
      if (String(msg.chat.id) !== senderId) {
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      const isOwner = senderId === ownerId;
      let isAllowed = isOwner;
      if (!isOwner) {
        const allowed = await listTelegramAllowedUsers(env);
        isAllowed = allowed.some((u) => u.id === senderId);
        if (isAllowed) await touchAllowedUserProfile(env, msg.from, allowed);
      }
      if (!isAllowed) {
        await handleUnauthorizedDm(env, botToken, ownerId, msg, hooks);
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      activeChatId = senderId;
      await handleMessage(env, botToken, senderId, msg, hooks, isOwner, ownerId);
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Unexpected error";
    await tgApi(botToken, "sendMessage", {
      chat_id: activeChatId,
      text: `\u26A0\uFE0F <b>Squash Bot Error:</b> <code>${escHtml(errMsg.slice(0, 350))}</code>`,
      parse_mode: "HTML"
    }).catch(() => {
    });
  }
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
}
async function handleMessage(env, botToken, ownerId, msg, hooks, isOwner = true, realOwnerId = ownerId) {
  const text = (msg.text || "").trim();
  const mediaInfo = extractMediaFromMessage(msg);
  if (mediaInfo) {
    if (!mediaInfo.isSupported) {
      await runBackground(hooks, async () => {
        await tgApi(botToken, "sendMessage", {
          chat_id: ownerId,
          reply_to_message_id: msg.message_id,
          text: `\u2139\uFE0F Skipped unsupported file <code>${escHtml(trunc(mediaInfo.fileName, 60))}</code>. Send a video, audio, archive (.zip/.7z/.rar), or .torrent file.`,
          parse_mode: "HTML"
        });
      });
      return;
    }
    const sz = typeof mediaInfo.media.file_size === "number" ? mediaInfo.media.file_size : null;
    if (sz && sz > MAX_TG_FILE_BYTES) {
      await runBackground(hooks, async () => {
        await tgApi(botToken, "sendMessage", {
          chat_id: ownerId,
          reply_to_message_id: msg.message_id,
          text: `\u26A0\uFE0F File exceeds Telegram's 4 GB limit (${fmtSize(sz)}). Upload to Gofile and paste the link here instead.`
        });
      });
      return;
    }
    if (mediaInfo.isTorrent) {
      const currentInbox = await listTelegramInbox(env, ownerId);
      if (currentInbox.length >= MAX_INBOX_ITEMS) {
        await tgApi(botToken, "sendMessage", {
          chat_id: ownerId,
          text: `\u26A0\uFE0F Inbox full (${MAX_INBOX_ITEMS} items max). Start or clear the current batch first.`
        });
        return;
      }
      if (sz && sz > 18e6) {
        await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: "\u26A0\uFE0F .torrent file too large (>18 MB)." });
        return;
      }
      const gf = await tgApi(botToken, "getFile", { file_id: mediaInfo.media.file_id });
      if (!gf.ok || !gf.result?.file_path) {
        await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: "\u26A0\uFE0F Could not fetch .torrent file from Telegram." });
        return;
      }
      const dl = await fetch(`${TG_API_BASE}/file/bot${botToken}/${gf.result.file_path}`);
      const bytes = new Uint8Array(await dl.arrayBuffer());
      const parsed = parseTorrentBytes(bytes);
      const inspId = randomId("insp");
      const torrentUri = `torrent://${inspId}/${encodeURIComponent(parsed.name || mediaInfo.fileName)}`;
      const ts = nowIso();
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO inspections (id, source_url, source_type, title, status, files_json, torrent_b64, total_size_bytes, created_at, updated_at)
           VALUES (?, ?, 'torrent', ?, 'ready', ?, ?, ?, ?, ?)`
        ).bind(
          inspId,
          torrentUri,
          parsed.name || mediaInfo.fileName,
          JSON.stringify(parsed.files),
          toBase64(bytes),
          parsed.totalSizeBytes,
          ts,
          ts
        ),
        env.DB.prepare(
          `INSERT INTO telegram_inbox (id, kind, chat_id, message_id, file_unique_id, source_url, source_type, title, size_bytes, inspection_id, status, created_at)
           VALUES (?, 'url', ?, ?, ?, ?, 'torrent', ?, ?, ?, 'queued', ?)`
        ).bind(
          randomId("tgi"),
          ownerId,
          msg.message_id,
          mediaInfo.media.file_unique_id,
          torrentUri,
          parsed.name || mediaInfo.fileName,
          parsed.totalSizeBytes,
          inspId,
          ts
        )
      ]);
      await runBackground(hooks, async () => {
        await setMessageReaction(botToken, ownerId, msg.message_id, "\u{1F44D}");
        if (await waitForBurstQuiet(env, ownerId, msg.message_id, { isBurstHint: true })) return;
        const [freshState, customPresets2, updated, activeCnt] = await Promise.all([
          getBotState(env, ownerId, isOwner),
          hooks.listCustomPresets(env),
          listTelegramInbox(env, ownerId),
          countActiveJobs(env)
        ]);
        const allPresets2 = [...BUILTIN_PRESETS, ...customPresets2];
        const view = buildMainPanel(
          updated,
          freshState,
          allPresets2,
          `\u{1F9F2} Added torrent (${parsed.files.length} files, ${fmtSize(parsed.totalSizeBytes)})`,
          activeCnt
        );
        await showOrEditPanel(env, botToken, ownerId, freshState, view, { forceNew: true, silent: true });
      });
      return;
    }
    const uniqHash = await sha256Hex(`tg:uniq:${mediaInfo.media.file_unique_id}`);
    const batchRes = await env.DB.batch([
      env.DB.prepare(
        "SELECT id, message_id, file_unique_id, title, created_at FROM telegram_inbox WHERE chat_id = ? AND status = 'queued' ORDER BY created_at DESC LIMIT ?"
      ).bind(ownerId, MAX_INBOX_ITEMS),
      env.DB.prepare(
        `SELECT j.album_url,
                (SELECT url FROM job_files WHERE job_id = j.id ORDER BY part_index ASC LIMIT 1) AS first_url
         FROM jobs j
         WHERE j.source_url_hash = ? AND j.status = 'completed'
         ORDER BY j.completed_at DESC LIMIT 1`
      ).bind(uniqHash)
    ]);
    const queuedRows = batchRes[0]?.results || [];
    const dupRow = batchRes[1]?.results?.[0] || null;
    if (queuedRows.length >= MAX_INBOX_ITEMS) {
      await runBackground(hooks, async () => {
        await tgApi(botToken, "sendMessage", {
          chat_id: ownerId,
          text: `\u26A0\uFE0F Inbox full (${MAX_INBOX_ITEMS} items max). Start or clear the current batch first.`
        });
      });
      return;
    }
    const isForwarded = Boolean(msg.forward_origin || msg.forward_date || msg.forward_from || msg.forward_from_chat);
    const hadRecentItem = queuedRows.length > 0 && Date.now() - Date.parse(queuedRows[0].created_at) < 12e3;
    const isBurstHint = isForwarded || Boolean(msg.media_group_id) || hadRecentItem;
    const alreadyQueued = queuedRows.find(
      (it) => it.message_id === msg.message_id || it.file_unique_id && it.file_unique_id === mediaInfo.media.file_unique_id
    );
    if (alreadyQueued) {
      await runBackground(hooks, async () => {
        await setMessageReaction(botToken, ownerId, msg.message_id, "\u{1F44C}");
        if (await waitForBurstQuiet(env, ownerId, msg.message_id, { isBurstHint: true })) return;
        const [freshState, customPresets2, updated, activeCnt] = await Promise.all([
          getBotState(env, ownerId, isOwner),
          hooks.listCustomPresets(env),
          listTelegramInbox(env, ownerId),
          countActiveJobs(env)
        ]);
        const allPresets2 = [...BUILTIN_PRESETS, ...customPresets2];
        const view = buildMainPanel(
          updated,
          freshState,
          allPresets2,
          `\u{1F44C} Already in inbox: ${trunc(alreadyQueued.title, 32)}`,
          activeCnt
        );
        await showOrEditPanel(env, botToken, ownerId, freshState, view, { forceNew: true, silent: true });
      });
      return;
    }
    const isDup = Boolean(dupRow);
    const dupUrl = dupRow ? dupRow.first_url || dupRow.album_url || null : null;
    const rawCaption = (msg.caption || "").trim();
    const autoCustomName = !isForwarded && rawCaption.length > 0 && rawCaption.length <= 100 && !rawCaption.includes("\n") && !/https?:\/\//i.test(rawCaption) && !rawCaption.startsWith("/") ? rawCaption : null;
    const srcUrl = `telegram://${ownerId}/${msg.message_id}?name=${encodeURIComponent(mediaInfo.fileName)}`;
    const itemId = randomId("tgi");
    await env.DB.prepare(
      `INSERT INTO telegram_inbox
       (id, kind, chat_id, message_id, media_group_id, file_id, file_unique_id, source_url, source_type,
        title, custom_name, mime_type, size_bytes, duration_sec, width, height, is_duplicate, duplicate_url, status, created_at)
       VALUES (?, 'media', ?, ?, ?, ?, ?, ?, 'telegram', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?)`
    ).bind(
      itemId,
      ownerId,
      msg.message_id,
      msg.media_group_id || null,
      mediaInfo.media.file_id,
      mediaInfo.media.file_unique_id,
      srcUrl,
      mediaInfo.fileName.slice(0, 180),
      autoCustomName,
      mediaInfo.media.mime_type || null,
      sz,
      typeof mediaInfo.media.duration === "number" ? mediaInfo.media.duration : null,
      typeof mediaInfo.media.width === "number" ? mediaInfo.media.width : null,
      typeof mediaInfo.media.height === "number" ? mediaInfo.media.height : null,
      isDup ? 1 : 0,
      dupUrl,
      nowIso()
    ).run();
    await runBackground(hooks, async () => {
      await setMessageReaction(botToken, ownerId, msg.message_id, isDup ? "\u{1F501}" : "\u{1F44D}");
      if (await waitForBurstQuiet(env, ownerId, msg.message_id, { isBurstHint })) {
        return;
      }
      const [freshState, customPresets2, updated, activeCnt] = await Promise.all([
        getBotState(env, ownerId, isOwner),
        hooks.listCustomPresets(env),
        listTelegramInbox(env, ownerId),
        countActiveJobs(env)
      ]);
      const allPresets2 = [...BUILTIN_PRESETS, ...customPresets2];
      freshState.lastMessageId = Math.max(freshState.lastMessageId || 0, msg.message_id);
      if (freshState.autoStart && updated.length > 0 && !(freshState.albumMode === "create_new" && !freshState.newAlbumName.trim())) {
        await triggerBotBatchStart(env, botToken, ownerId, freshState, allPresets2, { forceNew: true });
        return;
      }
      const recentBurstCount = updated.filter((it) => Date.now() - Date.parse(it.created_at) <= 15e3).length;
      const dupInInbox = updated.filter((it) => it.is_duplicate).length;
      const note = recentBurstCount > 1 ? `\u2705 Caught ${recentBurstCount} files${dupInInbox ? ` (${dupInInbox} dup \u2014 tap Remove below)` : ""}` : isDup ? `\u{1F501} Duplicate: "${trunc(mediaInfo.fileName, 26)}" was compressed before.` : autoCustomName ? `\u270F\uFE0F Added & renamed \u2192 ${trunc(autoCustomName, 30)}` : `\u2795 Queued ${trunc(mediaInfo.fileName, 34)}`;
      const view = buildMainPanel(updated, freshState, allPresets2, note, activeCnt);
      await showOrEditPanel(env, botToken, ownerId, freshState, view, { forceNew: true, silent: true });
    });
    return;
  }
  if (!text) return;
  const state = await getBotState(env, ownerId, isOwner);
  state.lastMessageId = msg.message_id;
  const customPresets = await hooks.listCustomPresets(env);
  const allPresets = [...BUILTIN_PRESETS, ...customPresets];
  if (text.startsWith("/")) {
    const [rawCmd, ...restParts] = text.split(/\s+/);
    const cmd = rawCmd.toLowerCase().split("@")[0];
    const arg = restParts.join(" ").trim();
    state.awaitingInput = null;
    if (cmd === "/start" || cmd === "/menu" || cmd === "/panel" || cmd === "/inbox") {
      const [items, activeCnt] = await Promise.all([listTelegramInbox(env, ownerId), countActiveJobs(env)]);
      const view = buildMainPanel(items, state, allPresets, void 0, activeCnt);
      await showOrEditPanel(env, botToken, ownerId, state, view, { forceNew: true });
      return;
    }
    if (cmd === "/help") {
      const help = [
        "\u{1F916} <b>Squash Telegram Bot Guide</b>",
        "",
        "<b>Send or forward:</b>",
        "\u2022 Videos up to <b>2 GB</b> (free) or <b>4 GB</b> (Premium) via MTProto",
        "\u2022 Archives (<code>.zip</code>, <code>.7z</code>, <code>.rar</code>), audio, or <code>.torrent</code> files",
        "\u2022 Links (Gofile, Pixeldrain, Direct, yt-dlp, HLS, magnet) \u2014 one per line",
        "\u2022 Inline rename for links: <code>https://... | My Title</code>",
        "\u2022 Direct upload caption = auto output name",
        "\u2022 <b>Reply</b> to any queued video/link with text to rename it!",
        "",
        "<b>Commands:</b>",
        "<code>/menu</code> \u2014 Open live control panel",
        "<code>/go</code> \u2014 Start compressing all queued items",
        "<code>/album [name]</code> \u2014 Pick Bunkr album or set new album name",
        "<code>/preset</code> \u2014 Pick encoder preset",
        "<code>/tune</code> \u2014 Tune CRF, speed, res, audio, film grain, runners",
        "<code>/status</code> \u2014 Live progress bars, cancel, retry & move album",
        "<code>/recent</code> \u2014 Recent completed jobs & Bunkr links",
        "<code>/stats</code> \u2014 All-time savings & runner usage",
        "<code>/rename 1 New Name</code> \u2014 Rename queued item #1",
        "<code>/remove 1</code> \u2014 Remove queued item #1",
        "<code>/clear</code> \u2014 Empty inbox",
        "<code>/autostart</code> \u2014 Toggle instant start for single sends",
        "<code>/sync</code> \u2014 Pull latest preset & album from web app",
        "<code>/cleanruns</code> \u2014 Delete finished GitHub Actions runs now"
      ].join("\n");
      await tgApi(botToken, "sendMessage", {
        chat_id: ownerId,
        text: help,
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: "\u{1F3AC} Open Inbox Panel", callback_data: "p:main" }]] }
      });
      return;
    }
    if (cmd === "/album") {
      if (arg) {
        if (arg.toLowerCase() === "none" || arg === "-") {
          state.albumMode = "none";
          state.albumId = "";
          state.albumName = "";
          state.albumUrl = "";
        } else {
          state.albumMode = "create_new";
          state.newAlbumName = arg.slice(0, 80);
        }
        await saveBotState(env, state);
        const items = await listTelegramInbox(env, ownerId);
        const view = buildMainPanel(items, state, allPresets, arg.toLowerCase() === "none" ? "\u{1F6AB} Cleared album" : `\u{1F195} New album: ${state.newAlbumName}`);
        await showOrEditPanel(env, botToken, ownerId, state, view, { forceNew: true });
        return;
      }
      let albums = [];
      let errMsg;
      try {
        albums = await getAlbumsCached(env, state, false);
      } catch (e) {
        errMsg = e instanceof Error ? e.message : "Failed to load Bunkr albums";
      }
      await showOrEditPanel(env, botToken, ownerId, state, buildAlbumMenu(state, albums, 0, errMsg), { forceNew: true });
      return;
    }
    if (cmd === "/preset") {
      await showOrEditPanel(env, botToken, ownerId, state, buildPresetMenu(state, allPresets, 0), { forceNew: true });
      return;
    }
    if (cmd === "/tune") {
      await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { forceNew: true });
      return;
    }
    if (cmd === "/status") {
      await hooks.reconcileActiveJobs(env).catch(() => {
      });
      await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env), { forceNew: true });
      return;
    }
    if (cmd === "/recent") {
      await showOrEditPanel(env, botToken, ownerId, state, await buildRecentView(env), { forceNew: true });
      return;
    }
    if (cmd === "/stats") {
      const settings = await getAppSettings(env);
      const stats = await getDashboardStats(env, settings.monthlyMinuteBudget);
      const txt = [
        "\u{1F4C8} <b>Squash Compression Stats</b>",
        "",
        `\u2022 Jobs: <b>${stats.completedJobs}</b> done \xB7 <b>${stats.activeJobs}</b> active \xB7 <b>${stats.failedJobs}</b> failed (${stats.totalJobs} total)`,
        `\u2022 Total input: <b>${fmtSize(stats.totalInputBytes)}</b>`,
        `\u2022 Total output: <b>${fmtSize(stats.totalOutputBytes)}</b>`,
        `\u2022 Space saved: <b>${fmtSize(stats.totalSavedBytes)}</b> (<b>${stats.savedPct}%</b>)`,
        `\u2022 Runner minutes (this month): <b>${stats.monthMinutesUsed} min</b> (unlimited on public repo)`
      ].join("\n");
      await tgApi(botToken, "sendMessage", {
        chat_id: ownerId,
        text: txt,
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: "\u{1F4CA} Live Jobs", callback_data: "p:stat" }, { text: "\u{1F3AC} Inbox", callback_data: "p:main" }]] }
      });
      return;
    }
    if (cmd === "/go") {
      await triggerBotBatchStart(env, botToken, ownerId, state, allPresets, { forceNew: true });
      return;
    }
    if (cmd === "/clear") {
      const n = await clearTelegramInbox(env, ownerId);
      const view = buildMainPanel([], state, allPresets, n > 0 ? `\u{1F5D1} Cleared ${n} item(s)` : "Inbox was already empty");
      await showOrEditPanel(env, botToken, ownerId, state, view, { forceNew: true });
      return;
    }
    if (cmd === "/autostart") {
      state.autoStart = !state.autoStart;
      await saveBotState(env, state);
      const items = await listTelegramInbox(env, ownerId);
      const view = buildMainPanel(items, state, allPresets, `\u{1F680} Auto-start is now ${state.autoStart ? "ON" : "OFF"}`);
      await showOrEditPanel(env, botToken, ownerId, state, view, { forceNew: true });
      return;
    }
    if (cmd === "/sync") {
      await syncStateFromWebComposer(env, state);
      const items = await listTelegramInbox(env, ownerId);
      const view = buildMainPanel(items, state, allPresets, "\u{1F504} Synced preset, album & runners from Squash web app");
      await showOrEditPanel(env, botToken, ownerId, state, view, { forceNew: true });
      return;
    }
    if (cmd === "/cleanruns") {
      if (!isOwner) {
        await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: "\u{1F512} Owner-only command." });
        return;
      }
      const res = await hooks.purgeCompletedRuns(env);
      await tgApi(botToken, "sendMessage", {
        chat_id: ownerId,
        text: res.deleted > 0 ? `\u{1F9F9} Deleted <b>${res.deleted}</b> finished GitHub Actions run(s)${res.remaining ? ` (${res.remaining} more remaining)` : ""}.` : "\u{1F9F9} No finished GitHub Actions runs to delete.",
        parse_mode: "HTML"
      });
      return;
    }
    if (cmd === "/users") {
      if (!isOwner) {
        await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: "\u{1F512} Owner-only command." });
        return;
      }
      await showOrEditPanel(env, botToken, ownerId, state, await buildUsersView(env, realOwnerId), { forceNew: true });
      return;
    }
    if (cmd === "/rename") {
      const m = arg.match(/^(\d+)\s+(.+)$/);
      const items = await listTelegramInbox(env, ownerId);
      if (!m) {
        await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: "Usage: <code>/rename 1 New Output Name</code>", parse_mode: "HTML" });
        return;
      }
      const idx = Number(m[1]) - 1;
      const newName = m[2].trim();
      if (idx < 0 || idx >= items.length) {
        await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: `No queued item #${m[1]} (have ${items.length}).` });
        return;
      }
      await renameTelegramInboxItem(env, items[idx].id, newName, ownerId);
      const updated = await listTelegramInbox(env, ownerId);
      await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(updated, state, allPresets, `\u270F\uFE0F Renamed #${m[1]} \u2192 ${trunc(newName, 30)}`), { forceNew: true });
      return;
    }
    if (cmd === "/remove") {
      const idx = Number(arg) - 1;
      const items = await listTelegramInbox(env, ownerId);
      if (!Number.isInteger(idx) || idx < 0 || idx >= items.length) {
        await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: `Usage: <code>/remove 1</code> (1\u2013${items.length})`, parse_mode: "HTML" });
        return;
      }
      const removedTitle = items[idx].title;
      await removeTelegramInboxItem(env, items[idx].id, ownerId);
      const updated = await listTelegramInbox(env, ownerId);
      await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(updated, state, allPresets, `\u274C Removed ${trunc(removedTitle, 32)}`), { forceNew: true });
      return;
    }
    if (cmd === "/cancel" && arg) {
      const res = await cancelJobFromBot(env, arg.trim());
      await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: res });
      return;
    }
    await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: "Unknown command. Send /help or /menu." });
    return;
  }
  if (state.awaitingInput) {
    const prompt = state.awaitingInput;
    state.awaitingInput = null;
    if (prompt.type === "new_album") {
      state.albumMode = "create_new";
      state.newAlbumName = text.slice(0, 80);
      await saveBotState(env, state);
      const items = await listTelegramInbox(env, ownerId);
      await showOrEditPanel(
        env,
        botToken,
        ownerId,
        state,
        buildMainPanel(items, state, allPresets, `\u{1F195} New album set: ${state.newAlbumName}`),
        { forceNew: true }
      );
      return;
    }
    if (prompt.type === "rename") {
      const clear = text === "-" || text.toLowerCase() === "reset";
      await renameTelegramInboxItem(env, prompt.itemId, clear ? "" : text, ownerId);
      await saveBotState(env, state);
      const items = await listTelegramInbox(env, ownerId);
      await showOrEditPanel(
        env,
        botToken,
        ownerId,
        state,
        buildMainPanel(items, state, allPresets, clear ? "\u21A9 Reset filename" : `\u270F\uFE0F Renamed \u2192 ${trunc(text, 32)}`),
        { forceNew: true }
      );
      return;
    }
    if (prompt.type === "crf") {
      const n = Number(text);
      const { config } = resolveEffectiveConfig(state, allPresets);
      const maxCrf = config.videoCodec === "libsvtav1" ? 60 : 42;
      if (!Number.isFinite(n) || n < 14 || n > maxCrf) {
        state.awaitingInput = prompt;
        await saveBotState(env, state);
        await tgApi(botToken, "sendMessage", {
          chat_id: ownerId,
          text: `Enter a number between <b>14</b> and <b>${maxCrf}</b> (or tap Cancel).`,
          parse_mode: "HTML",
          reply_markup: { inline_keyboard: [[{ text: "\u2716 Cancel", callback_data: "p:xc" }]] }
        });
        return;
      }
      state.crfOverride = Math.round(n);
      await saveBotState(env, state);
      await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { forceNew: true });
      return;
    }
  }
  if (msg.reply_to_message?.message_id) {
    const target = await env.DB.prepare(
      "SELECT id, title FROM telegram_inbox WHERE chat_id = ? AND message_id = ? AND status = 'queued' LIMIT 1"
    ).bind(ownerId, msg.reply_to_message.message_id).first();
    if (target) {
      const clear = text === "-" || text.toLowerCase() === "reset";
      await renameTelegramInboxItem(env, target.id, clear ? "" : text, ownerId);
      const items = await listTelegramInbox(env, ownerId);
      await showOrEditPanel(
        env,
        botToken,
        ownerId,
        state,
        buildMainPanel(items, state, allPresets, clear ? `\u21A9 Reset name for ${trunc(target.title, 24)}` : `\u270F\uFE0F Renamed \u2192 ${trunc(text, 32)}`),
        { forceNew: true }
      );
      return;
    }
  }
  const urls = extractUrlsWithNames(text);
  if (urls.length > 0) {
    const currentInbox = await listTelegramInbox(env, ownerId);
    const existingSet = new Set(currentInbox.map((it) => it.source_url));
    const room = Math.max(0, MAX_INBOX_ITEMS - currentInbox.length);
    const addedIds = [];
    let skippedDup = 0;
    for (const entry of urls.slice(0, room)) {
      if (existingSet.has(entry.url)) {
        skippedDup++;
        continue;
      }
      const stype = classifySourceUrl(entry.url, "auto");
      const title = filenameFromUrl(entry.url);
      const dup = await checkDuplicate(env, entry.url);
      const id = randomId("tgi");
      await env.DB.prepare(
        `INSERT INTO telegram_inbox
         (id, kind, chat_id, message_id, source_url, source_type, title, custom_name, is_duplicate, duplicate_url, status, created_at)
         VALUES (?, 'url', ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?)`
      ).bind(id, ownerId, msg.message_id, entry.url, stype, title, entry.customName, dup.isDup ? 1 : 0, dup.url, nowIso()).run();
      existingSet.add(entry.url);
      addedIds.push(id);
    }
    await runBackground(hooks, async () => {
      await setMessageReaction(botToken, ownerId, msg.message_id, addedIds.length > 0 ? "\u{1F44D}" : "\u{1F44C}");
      if (addedIds.length > 0 && await waitForBurstQuiet(env, ownerId, msg.message_id, { isBurstHint: false })) {
        return;
      }
      const [freshState, updated, activeCnt] = await Promise.all([
        getBotState(env, ownerId, isOwner),
        listTelegramInbox(env, ownerId),
        countActiveJobs(env)
      ]);
      freshState.lastMessageId = Math.max(freshState.lastMessageId || 0, msg.message_id);
      if (freshState.autoStart && updated.length > 0 && !(freshState.albumMode === "create_new" && !freshState.newAlbumName.trim())) {
        await triggerBotBatchStart(env, botToken, ownerId, freshState, allPresets, { forceNew: true });
        return;
      }
      const note = addedIds.length > 0 ? `\u{1F517} Added ${addedIds.length} link${addedIds.length === 1 ? "" : "s"}${skippedDup ? ` (${skippedDup} already queued)` : ""}` : "\u{1F44C} Link(s) already in inbox";
      await showOrEditPanel(env, botToken, ownerId, freshState, buildMainPanel(updated, freshState, allPresets, note, activeCnt), {
        forceNew: true,
        silent: true
      });
    });
    return;
  }
  await saveBotState(env, state);
  await tgApi(botToken, "sendMessage", {
    chat_id: ownerId,
    text: "Send or forward a <b>video</b>, paste <b>URL(s)</b>, reply to a queued video to rename it, or tap /menu.",
    parse_mode: "HTML"
  });
}
async function syncStateFromWebComposer(env, state) {
  const comp = await getComposerState(env);
  state.presetId = comp.presetId || "asmr-av1-essential";
  state.crfOverride = null;
  state.speedOverride = null;
  state.audioMode = null;
  state.maxResOverride = null;
  state.filmGrainOverride = null;
  state.albumMode = comp.albumMode || "none";
  state.albumId = String(comp.albumId || "");
  state.newAlbumName = comp.newAlbumName || "";
  state.newAlbumPublic = Boolean(comp.newAlbumPublic);
  state.maxParallel = MAX_PARALLEL_RUNNERS;
  if (comp.config.delivery) state.delivery = comp.config.delivery;
  if (state.albumMode === "existing" && state.albumId) {
    const albums = await getAlbumsCached(env, state, true).catch(() => state.albumCache);
    const found = albums.find((a) => a.id === state.albumId);
    state.albumName = found?.name || "";
    state.albumUrl = found?.url || "";
  } else {
    state.albumName = "";
    state.albumUrl = "";
  }
  await saveBotState(env, state);
}
async function cancelJobFromBot(env, jobId) {
  const job = await env.DB.prepare("SELECT id, title, gh_run_id, status FROM jobs WHERE id = ?").bind(jobId).first();
  if (!job) return "Job not found.";
  if (["completed", "failed", "cancelled"].includes(job.status)) return `Job already ${job.status}.`;
  let ghCancelled = false;
  if (job.gh_run_id) {
    ghCancelled = await cancelWorkflowRun(env, job.gh_run_id).catch(() => false);
  }
  await env.DB.prepare(
    "UPDATE jobs SET status = 'cancelled', stage_label = 'Cancelled', updated_at = ?, completed_at = ? WHERE id = ?"
  ).bind(nowIso(), nowIso(), job.id).run();
  await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(job.id).run();
  return `\u{1F6D1} Cancelled "${trunc(job.title, 36)}"${ghCancelled ? " (+ GitHub runner)" : ""}.`;
}
async function triggerBotBatchStart(env, botToken, ownerId, state, allPresets, opts) {
  const needsBunkr = state.delivery === "bunkr" || state.delivery === "both";
  if (needsBunkr && state.albumMode === "create_new" && !state.newAlbumName.trim()) {
    state.awaitingInput = { type: "new_album" };
    await saveBotState(env, state);
    await tgApi(botToken, "sendMessage", {
      chat_id: ownerId,
      text: "\u{1F195} Type a <b>name for the new Bunkr album</b> first (then tap Start):",
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "\u2716 Cancel", callback_data: "p:xc" }]] }
    });
    return;
  }
  const isOwner = !state.stateKey || state.stateKey === BOT_STATE_KEY;
  const { preset, config } = resolveEffectiveConfig(state, allPresets);
  const launched = await dispatchTelegramInbox(env, {
    itemIds: opts?.itemIds,
    presetId: preset.id,
    presetName: preset.name,
    config,
    albumMode: state.albumMode,
    albumId: state.albumId || null,
    albumName: state.albumName || null,
    albumUrl: state.albumUrl || null,
    newAlbumName: state.newAlbumName || null,
    newAlbumPublic: state.newAlbumPublic,
    maxParallel: MAX_PARALLEL_RUNNERS,
    rememberCreatedAlbumInBot: true,
    replyToMessageId: state.lastMessageId,
    chatId: ownerId,
    isOwner
  });
  const freshState = await getBotState(env, ownerId, isOwner);
  const remaining = await listTelegramInbox(env, ownerId);
  const summary = [
    `\u{1F680} <b>Started ${launched.jobIds.length} job${launched.jobIds.length === 1 ? "" : "s"}!</b>`,
    `\u{1F39B} <b>${escHtml(preset.name)}</b> \xB7 <code>${escHtml(summarizeShortConfig(config))}</code>`,
    launched.album ? `\u{1F4C1} Album: <b>${escHtml(launched.album.name)}</b>${launched.createdAlbum ? " <i>(created & saved)</i>" : ""}` : needsBunkr ? "\u{1F4C1} Album: <i>No album (root)</i>" : "\u{1F4E4} Dest: <b>Telegram DM only</b>",
    `\u{1F4E4} Delivery: <b>${deliveryBadge(state.delivery)}</b> \xB7 \u26A1 <b>${Math.min(MAX_PARALLEL_RUNNERS, launched.jobIds.length)}</b> parallel (max ${MAX_PARALLEL_RUNNERS})${launched.jobIds.length > MAX_PARALLEL_RUNNERS ? ` \xB7 <b>${launched.jobIds.length - MAX_PARALLEL_RUNNERS}</b> queued` : ""}`,
    launched.jobIds.length > 1 ? "<i>Note: Telegram files download up to 3 at a time via parallel MTProto, then encode up to 20 in parallel.</i>" : ""
  ].filter(Boolean).join("\n");
  const kb = [
    [
      { text: "\u{1F4CA} Live Status", callback_data: "p:stat" },
      ...launched.album?.url ? [{ text: "\u{1F4C2} Open Album", url: launched.album.url }] : []
    ],
    [{ text: remaining.length ? `\u{1F3AC} Inbox (${remaining.length} left)` : "\u{1F3AC} New Inbox Panel", callback_data: "p:main" }]
  ];
  const prevTracked = await clearTrackedPanel(env, ownerId);
  const oldPanelToRemove = !opts?.editMessageId ? prevTracked || freshState.panelMessageId : null;
  freshState.panelMessageId = null;
  await saveBotState(env, freshState);
  if (opts?.editMessageId) {
    await tgApi(botToken, "editMessageText", {
      chat_id: ownerId,
      message_id: opts.editMessageId,
      text: summary,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: { inline_keyboard: kb }
    });
  } else {
    await tgApi(botToken, "sendMessage", {
      chat_id: ownerId,
      text: summary,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: { inline_keyboard: kb }
    });
    if (oldPanelToRemove) {
      await tgApi(botToken, "deleteMessage", { chat_id: ownerId, message_id: oldPanelToRemove }).catch(() => {
      });
    }
  }
}
async function handleCallback(env, botToken, ownerId, cq, hooks, isOwner = true, realOwnerId = ownerId) {
  const data = String(cq.data || "");
  const msgId = cq.message?.message_id;
  const answer = (text, alert = false) => tgApi(botToken, "answerCallbackQuery", {
    callback_query_id: cq.id,
    ...text ? { text: text.slice(0, 190) } : {},
    ...alert ? { show_alert: true } : {}
  });
  const state = await getBotState(env, ownerId, isOwner);
  const customPresets = await hooks.listCustomPresets(env);
  const allPresets = [...BUILTIN_PRESETS, ...customPresets];
  if (data === "p:xc") {
    state.awaitingInput = null;
    await saveBotState(env, state);
    await answer("Cancelled");
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets), { editMessageId: msgId });
    return;
  }
  if (data === "p:main") {
    state.awaitingInput = null;
    const [items, activeCnt] = await Promise.all([listTelegramInbox(env, ownerId), countActiveJobs(env)]);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets, void 0, activeCnt), { editMessageId: msgId });
    await answer();
    return;
  }
  if (data === "p:rmdups") {
    const removed = await removeDuplicateInboxItems(env, ownerId);
    const [items, activeCnt] = await Promise.all([listTelegramInbox(env, ownerId), countActiveJobs(env)]);
    await answer(removed > 0 ? `Removed ${removed} duplicate${removed === 1 ? "" : "s"}` : "No duplicates in inbox");
    await showOrEditPanel(
      env,
      botToken,
      ownerId,
      state,
      buildMainPanel(items, state, allPresets, removed > 0 ? `\u{1F9F9} Removed ${removed} duplicate${removed === 1 ? "" : "s"}` : void 0, activeCnt),
      { editMessageId: msgId }
    );
    return;
  }
  if (data === "p:go") {
    const items = await listTelegramInbox(env, ownerId);
    if (!items.length) {
      await answer("Inbox is empty \u2014 forward a video or link first", true);
      return;
    }
    await answer(`Starting ${items.length} job(s)\u2026`);
    await triggerBotBatchStart(env, botToken, ownerId, state, allPresets, { editMessageId: msgId });
    return;
  }
  if (data.startsWith("p:alb:")) {
    const page = Number(data.slice(6)) || 0;
    let albums = [];
    let errMsg;
    try {
      albums = await getAlbumsCached(env, state, false);
    } catch (e) {
      errMsg = e instanceof Error ? e.message : "Failed to fetch albums";
    }
    await showOrEditPanel(env, botToken, ownerId, state, buildAlbumMenu(state, albums, page, errMsg), { editMessageId: msgId });
    await answer();
    return;
  }
  if (data === "p:albref") {
    let albums = [];
    let errMsg;
    try {
      albums = await getAlbumsCached(env, state, true);
      await answer(`Loaded ${albums.length} album(s)`);
    } catch (e) {
      errMsg = e instanceof Error ? e.message : "Refresh failed";
      await answer("Could not refresh Bunkr albums", true);
    }
    await showOrEditPanel(env, botToken, ownerId, state, buildAlbumMenu(state, albums, 0, errMsg), { editMessageId: msgId });
    return;
  }
  if (data === "p:aset:none") {
    state.albumMode = "none";
    state.albumId = "";
    state.albumName = "";
    state.albumUrl = "";
    await saveBotState(env, state);
    await answer("Album: None (root)");
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets), { editMessageId: msgId });
    return;
  }
  if (data === "p:aset:auto") {
    state.albumMode = "auto_per_batch";
    await saveBotState(env, state);
    await answer("Album: Auto per batch");
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets), { editMessageId: msgId });
    return;
  }
  if (data === "p:aset:pub") {
    state.newAlbumPublic = !state.newAlbumPublic;
    await saveBotState(env, state);
    const albums = state.albumCache;
    await showOrEditPanel(env, botToken, ownerId, state, buildAlbumMenu(state, albums, 0), { editMessageId: msgId });
    await answer(`New albums: ${state.newAlbumPublic ? "Public" : "Private"}`);
    return;
  }
  if (data === "p:aset:new") {
    state.awaitingInput = { type: "new_album" };
    await saveBotState(env, state);
    await answer();
    await tgApi(botToken, "sendMessage", {
      chat_id: ownerId,
      text: `\u{1F195} Reply with the <b>new Bunkr album name</b> (${state.newAlbumPublic ? "\u{1F310} Public" : "\u{1F512} Private"}):`,
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "\u2716 Cancel", callback_data: "p:xc" }]] }
    });
    return;
  }
  if (data.startsWith("p:aset:id:")) {
    const aid = data.slice(10);
    const found = state.albumCache.find((a) => a.id === aid);
    state.albumMode = "existing";
    state.albumId = aid;
    state.albumName = found?.name || `Album #${aid}`;
    state.albumUrl = found?.url || "";
    await saveBotState(env, state);
    await answer(`Selected: ${trunc(state.albumName, 40)}`);
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets), { editMessageId: msgId });
    return;
  }
  if (data.startsWith("p:pre:")) {
    const page = Number(data.slice(6)) || 0;
    await showOrEditPanel(env, botToken, ownerId, state, buildPresetMenu(state, allPresets, page), { editMessageId: msgId });
    await answer();
    return;
  }
  if (data.startsWith("p:pset:") || data.startsWith("p:pseti:")) {
    const chosen = data.startsWith("p:pseti:") ? allPresets[Number(data.slice(8))] : allPresets.find((p) => p.id === data.slice(7));
    if (chosen) {
      state.presetId = chosen.id;
      state.crfOverride = null;
      state.speedOverride = null;
      state.audioMode = null;
      state.maxResOverride = null;
      state.filmGrainOverride = null;
      await saveBotState(env, state);
      await answer(`Preset: ${chosen.name}`);
    } else {
      await answer("Preset not found");
    }
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets), { editMessageId: msgId });
    return;
  }
  if (data === "p:tune") {
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer();
    return;
  }
  if (data.startsWith("p:tc:")) {
    const delta = Number(data.slice(5)) || 0;
    const { config } = resolveEffectiveConfig(state, allPresets);
    const maxCrf = config.videoCodec === "libsvtav1" ? 60 : 42;
    state.crfOverride = Math.max(14, Math.min(maxCrf, config.crf + delta));
    await saveBotState(env, state);
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(`CRF \u2192 ${state.crfOverride}`);
    return;
  }
  if (data === "p:tcin") {
    const { config } = resolveEffectiveConfig(state, allPresets);
    const maxCrf = config.videoCodec === "libsvtav1" ? 60 : 42;
    state.awaitingInput = { type: "crf" };
    await saveBotState(env, state);
    await answer();
    await tgApi(botToken, "sendMessage", {
      chat_id: ownerId,
      text: `\u{1F39A} Send a CRF value (<b>14\u2013${maxCrf}</b>, current: <b>${config.crf}</b>):`,
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "\u2716 Cancel", callback_data: "p:xc" }]] }
    });
    return;
  }
  if (data.startsWith("p:tsp:")) {
    state.speedOverride = data.slice(6);
    await saveBotState(env, state);
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(`Speed \u2192 ${state.speedOverride}`);
    return;
  }
  if (data.startsWith("p:tres:")) {
    const r = data.slice(7);
    if (r === "source" || r === "1080" || r === "720") {
      state.maxResOverride = r;
      await saveBotState(env, state);
    }
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(`Max res \u2192 ${r === "source" ? "Original" : `${r}p`}`);
    return;
  }
  if (data.startsWith("p:ta:")) {
    const a = data.slice(5);
    if (a === "copy" || a === "aac_192" || a === "opus_128") {
      state.audioMode = a;
      await saveBotState(env, state);
    }
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(`Audio \u2192 ${a}`);
    return;
  }
  if (data.startsWith("p:tfg:")) {
    const fg = Number(data.slice(6));
    if (Number.isFinite(fg) && fg >= 0 && fg <= 50) {
      state.filmGrainOverride = Math.round(fg);
      await saveBotState(env, state);
    }
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(fg === 0 ? "Film grain off" : `Film grain \u2192 ${fg}`);
    return;
  }
  if (data.startsWith("p:tpar:")) {
    state.maxParallel = MAX_PARALLEL_RUNNERS;
    await saveBotState(env, state);
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(`Always uses max (${MAX_PARALLEL_RUNNERS}) runners \xB7 overflow auto-queued`);
    return;
  }
  if (data === "p:tauto") {
    state.autoStart = !state.autoStart;
    await saveBotState(env, state);
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(`Auto-start ${state.autoStart ? "ON" : "OFF"}`);
    return;
  }
  if (data === "p:trst") {
    state.crfOverride = null;
    state.speedOverride = null;
    state.audioMode = null;
    state.maxResOverride = null;
    state.filmGrainOverride = null;
    await saveBotState(env, state);
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer("Reset overrides");
    return;
  }
  if (data === "p:dest") {
    await showOrEditPanel(env, botToken, ownerId, state, buildDeliveryMenu(state), { editMessageId: msgId });
    await answer();
    return;
  }
  if (data.startsWith("p:dset:")) {
    const d = data.slice(7);
    if (d === "bunkr" || d === "telegram" || d === "both") {
      state.delivery = d;
      await saveBotState(env, state);
      await answer(`Delivery: ${deliveryBadge(d)}`);
    }
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets), { editMessageId: msgId });
    return;
  }
  if (data.startsWith("p:items:")) {
    const page = Number(data.slice(8)) || 0;
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildItemsMenu(items, page), { editMessageId: msgId });
    await answer();
    return;
  }
  if (data.startsWith("p:ren:")) {
    const id = data.slice(6);
    const items = await listTelegramInbox(env, ownerId);
    const found = items.find((i) => i.id === id);
    if (!found) {
      await answer("Item no longer in inbox");
      return;
    }
    state.awaitingInput = { type: "rename", itemId: id, itemTitle: found.title };
    await saveBotState(env, state);
    await answer();
    await tgApi(botToken, "sendMessage", {
      chat_id: ownerId,
      text: `\u270F\uFE0F Send the new output name for:
<code>${escHtml(found.title)}</code>
<i>(Send <code>-</code> to reset to original)</i>`,
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "\u2716 Cancel", callback_data: "p:xc" }]] }
    });
    return;
  }
  if (data.startsWith("p:rm:")) {
    const id = data.slice(5);
    await removeTelegramInboxItem(env, id, ownerId);
    const items = await listTelegramInbox(env, ownerId);
    await answer("Removed");
    if (items.length === 0) {
      await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel([], state, allPresets), { editMessageId: msgId });
    } else {
      await showOrEditPanel(env, botToken, ownerId, state, buildItemsMenu(items, 0), { editMessageId: msgId });
    }
    return;
  }
  if (data.startsWith("p:run1:")) {
    const id = data.slice(7);
    await answer("Starting item\u2026");
    await triggerBotBatchStart(env, botToken, ownerId, state, allPresets, { itemIds: [id], editMessageId: msgId });
    return;
  }
  if (data === "p:clr") {
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(
      env,
      botToken,
      ownerId,
      state,
      {
        text: `\u{1F5D1} Clear all <b>${items.length}</b> queued items from Inbox?`,
        keyboard: [
          [
            { text: "\u2705 Yes, Clear All", callback_data: "p:clr:ok" },
            { text: "\u2716 Keep", callback_data: "p:main" }
          ]
        ]
      },
      { editMessageId: msgId }
    );
    await answer();
    return;
  }
  if (data === "p:clr:ok") {
    const n = await clearTelegramInbox(env, ownerId);
    await answer(`Cleared ${n} item(s)`);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel([], state, allPresets, `\u{1F5D1} Cleared ${n} item(s)`), {
      editMessageId: msgId
    });
    return;
  }
  if (data === "p:sync") {
    await syncStateFromWebComposer(env, state);
    await answer("Synced from Squash web app");
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets, "\u{1F504} Synced defaults from web app"), {
      editMessageId: msgId
    });
    return;
  }
  if (data === "p:stat") {
    await hooks.reconcileActiveJobs(env).catch(() => {
    });
    await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env), { editMessageId: msgId });
    await answer("Refreshed");
    return;
  }
  if (data === "p:recent") {
    await showOrEditPanel(env, botToken, ownerId, state, await buildRecentView(env), { editMessageId: msgId });
    await answer();
    return;
  }
  if (data === "p:clean") {
    if (!isOwner) {
      await answer("\u{1F512} Owner only", true);
      return;
    }
    const res = await hooks.purgeCompletedRuns(env);
    await answer(res.deleted > 0 ? `Deleted ${res.deleted} finished run(s)` : "No finished runs to delete", true);
    return;
  }
  if (data === "u:list") {
    if (!isOwner) {
      await answer("\u{1F512} Owner only", true);
      return;
    }
    await showOrEditPanel(env, botToken, ownerId, state, await buildUsersView(env, realOwnerId), { editMessageId: msgId });
    await answer();
    return;
  }
  if (data === "u:pw") {
    if (!isOwner) {
      await answer("\u{1F512} Owner only", true);
      return;
    }
    const cur = await getTelegramAuthConfig(env);
    const next2 = await setTelegramAuthConfig(env, !cur.allowPasswordLogin);
    await showOrEditPanel(env, botToken, ownerId, state, await buildUsersView(env, realOwnerId), { editMessageId: msgId });
    await answer(`Password login ${next2.allowPasswordLogin ? "enabled" : "disabled"}`);
    return;
  }
  if (data.startsWith("u:rev:")) {
    if (!isOwner) {
      await answer("\u{1F512} Owner only", true);
      return;
    }
    const targetId = data.slice(6);
    const res = await removeTelegramAllowedUser(env, targetId);
    await answer(res.removed ? `Revoked ID ${targetId}` : res.error || "Already removed", !res.ok);
    await showOrEditPanel(env, botToken, ownerId, state, await buildUsersView(env, realOwnerId), { editMessageId: msgId });
    return;
  }
  if (data.startsWith("p:cancel:")) {
    const jid = data.slice(9);
    const msg = await cancelJobFromBot(env, jid);
    await answer(msg);
    await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env), { editMessageId: msgId });
    return;
  }
  if (data.startsWith("retry:")) {
    const jid = data.slice(6);
    const res = await hooks.retryJobById(env, jid);
    if (res.ok) {
      await answer(`\u{1F501} Retrying ${trunc(res.title || jid, 30)}`);
      await tgApi(botToken, "sendMessage", {
        chat_id: ownerId,
        text: `\u{1F501} <b>Retrying:</b> ${escHtml(res.title || jid)} (<code>${escHtml(res.newJobId || "")}</code>)`,
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: "\u{1F4CA} Live Status", callback_data: "p:stat" }]] }
      });
    } else {
      await answer(res.error || "Retry failed", true);
    }
    return;
  }
  if (data === "p:canall") {
    const activeCnt = await countActiveJobs(env);
    if (activeCnt === 0) {
      await answer("No active jobs to cancel");
      return;
    }
    await showOrEditPanel(
      env,
      botToken,
      ownerId,
      state,
      {
        text: `\u{1F6D1} Cancel all <b>${activeCnt}</b> active running/queued jobs?`,
        keyboard: [
          [
            { text: `\u2705 Yes, Cancel ${activeCnt}`, callback_data: "p:canall:ok" },
            { text: "\u2716 Keep Running", callback_data: "p:stat" }
          ]
        ]
      },
      { editMessageId: msgId }
    );
    await answer();
    return;
  }
  if (data === "p:canall:ok") {
    const { results: activeRows } = await env.DB.prepare(
      "SELECT id, gh_run_id FROM jobs WHERE status NOT IN ('completed','failed','cancelled') LIMIT 100"
    ).all();
    const rows = activeRows || [];
    const runIds = Array.from(new Set(rows.map((r) => r.gh_run_id).filter((x) => typeof x === "number" && x > 0)));
    await Promise.all(runIds.map((rid) => cancelWorkflowRun(env, rid).catch(() => false)));
    const ts = nowIso();
    for (const r of rows) {
      await env.DB.batch([
        env.DB.prepare("UPDATE jobs SET status = 'cancelled', stage_label = 'Cancelled', updated_at = ?, completed_at = ? WHERE id = ?").bind(ts, ts, r.id),
        env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(r.id)
      ]);
    }
    await answer(`Cancelled ${rows.length} job(s)`);
    await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env), { editMessageId: msgId });
    return;
  }
  if (data.startsWith("p:moveall:")) {
    const page = Number(data.slice(10)) || 0;
    const [albums, activeCnt] = await Promise.all([
      getAlbumsCached(env, state, false).catch(() => state.albumCache),
      countActiveJobs(env)
    ]);
    const perPage = 6;
    const totalPages = Math.max(1, Math.ceil(albums.length / perPage));
    const p = Math.max(0, Math.min(totalPages - 1, page));
    const slice = albums.slice(p * perPage, (p + 1) * perPage);
    const kb = [
      [{ text: "\u{1F6AB} No Album (root)", callback_data: "p:maset:none" }],
      ...slice.map((a) => [{ text: `\u{1F4C1} ${trunc(a.name, 36)}`, callback_data: `p:maset:${a.id}` }])
    ];
    if (totalPages > 1) {
      const nav = [];
      if (p > 0) nav.push({ text: "\u25C0 Prev", callback_data: `p:moveall:${p - 1}` });
      if (p < totalPages - 1) nav.push({ text: "Next \u25B6", callback_data: `p:moveall:${p + 1}` });
      if (nav.length) kb.push(nav);
    }
    kb.push([{ text: "\u2B05 Back to Status", callback_data: "p:stat" }]);
    await showOrEditPanel(
      env,
      botToken,
      ownerId,
      state,
      { text: `\u{1F4C1} <b>Move all ${activeCnt} active jobs</b> to Bunkr album:`, keyboard: kb },
      { editMessageId: msgId }
    );
    await answer();
    return;
  }
  if (data.startsWith("p:maset:")) {
    const target = data.slice(8);
    const album = target === "none" ? { id: null, name: null, url: null } : (() => {
      const f = state.albumCache.find((a) => a.id === target);
      return { id: target, name: f?.name || `Album #${target}`, url: f?.url || null };
    })();
    const { results: activeRows } = await env.DB.prepare(
      "SELECT id FROM jobs WHERE status NOT IN ('completed','failed','cancelled') LIMIT 100"
    ).all();
    let moved = 0;
    for (const r of activeRows || []) {
      const res = await hooks.reassignJobAlbum(env, r.id, album);
      if (res.ok) moved++;
    }
    await answer(`Moved ${moved} active job(s) \u2192 ${album.name || "No Album"}`);
    await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env), { editMessageId: msgId });
    return;
  }
  if (data.startsWith("p:move:")) {
    const parts = data.split(":");
    const jid = parts[2];
    const page = Number(parts[3]) || 0;
    const albums = await getAlbumsCached(env, state, false).catch(() => state.albumCache);
    const perPage = 6;
    const totalPages = Math.max(1, Math.ceil(albums.length / perPage));
    const p = Math.max(0, Math.min(totalPages - 1, page));
    const slice = albums.slice(p * perPage, (p + 1) * perPage);
    const kb = [
      [{ text: "\u{1F6AB} No Album (root)", callback_data: `p:mset:${jid}:none` }],
      ...slice.map((a) => [{ text: `\u{1F4C1} ${trunc(a.name, 36)}`, callback_data: `p:mset:${jid}:${a.id}` }])
    ];
    if (totalPages > 1) {
      const nav = [];
      if (p > 0) nav.push({ text: "\u25C0 Prev", callback_data: `p:move:${jid}:${p - 1}` });
      if (p < totalPages - 1) nav.push({ text: "Next \u25B6", callback_data: `p:move:${jid}:${p + 1}` });
      if (nav.length) kb.push(nav);
    }
    kb.push([{ text: "\u2B05 Back to Status", callback_data: "p:stat" }]);
    await showOrEditPanel(
      env,
      botToken,
      ownerId,
      state,
      { text: `\u{1F4C1} <b>Move active job</b> <code>${escHtml(jid)}</code> to Bunkr album:`, keyboard: kb },
      { editMessageId: msgId }
    );
    await answer();
    return;
  }
  if (data.startsWith("p:mset:")) {
    const parts = data.split(":");
    const jid = parts[2];
    const target = parts[3];
    const album = target === "none" ? { id: null, name: null, url: null } : (() => {
      const f = state.albumCache.find((a) => a.id === target);
      return { id: target, name: f?.name || `Album #${target}`, url: f?.url || null };
    })();
    const res = await hooks.reassignJobAlbum(env, jid, album);
    await answer(res.ok ? `Moved to ${album.name || "No Album"}` : res.error || "Could not move", !res.ok);
    await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env), { editMessageId: msgId });
    return;
  }
  await answer();
}
function expectedWebhookUrl(env, requestUrl) {
  const base = (env.APP_BASE_URL || (requestUrl ? new URL(requestUrl).origin : "https://squashvid.vercel.app")).trim().replace(/\/+$/, "");
  return `${base}/api/telegram/webhook`;
}
async function getTelegramBotStatus(env, requestUrl) {
  await ensureTelegramInboxTable(env);
  const [{ botToken, ownerId, webhookSecret }, allowedUsers, authCfg] = await Promise.all([
    resolveTelegramCreds(env),
    listTelegramAllowedUsers(env),
    getTelegramAuthConfig(env)
  ]);
  const expected = expectedWebhookUrl(env, requestUrl);
  const cntRow = await env.DB.prepare("SELECT COUNT(*) AS n FROM telegram_inbox WHERE status = 'queued'").first();
  const inboxCount = Number(cntRow?.n || 0);
  if (!botToken) {
    return {
      configured: false,
      hasWebhookSecret: Boolean(webhookSecret),
      webhookActive: false,
      webhookUrl: "",
      expectedWebhookUrl: expected,
      pendingUpdates: 0,
      lastError: null,
      botUsername: null,
      botName: null,
      ownerIdLocked: Boolean(ownerId),
      ownerId: ownerId || null,
      allowPasswordLogin: authCfg.allowPasswordLogin,
      allowedUsers,
      inboxCount
    };
  }
  const [me, wh] = await Promise.all([
    tgApi(botToken, "getMe"),
    tgApi(botToken, "getWebhookInfo")
  ]);
  const whUrl = wh.ok ? String(wh.result?.url || "") : "";
  return {
    configured: Boolean(botToken && ownerId),
    hasWebhookSecret: Boolean(webhookSecret),
    webhookActive: Boolean(whUrl && whUrl === expected),
    webhookUrl: whUrl,
    expectedWebhookUrl: expected,
    pendingUpdates: Number(wh.result?.pending_update_count || 0),
    lastError: wh.result?.last_error_message || (!me.ok ? me.description || "Bot API error" : null),
    botUsername: me.result?.username || null,
    botName: me.result?.first_name || null,
    ownerIdLocked: Boolean(ownerId && /^\d+$/.test(ownerId)),
    ownerId: ownerId || null,
    allowPasswordLogin: authCfg.allowPasswordLogin,
    allowedUsers,
    inboxCount
  };
}
async function registerTelegramWebhook(env, requestUrl) {
  const { botToken, ownerId, webhookSecret } = await resolveTelegramCreds(env);
  if (!botToken) return { ok: false, error: "Telegram Bot Token is not configured." };
  if (!ownerId || !/^\d+$/.test(ownerId)) {
    return { ok: false, error: "Telegram Chat / Owner ID must be a numeric user ID." };
  }
  if (!webhookSecret) {
    return { ok: false, error: "TG_WEBHOOK_SECRET environment variable is missing on the server." };
  }
  const hookUrl = expectedWebhookUrl(env, requestUrl);
  const setRes = await tgApi(botToken, "setWebhook", {
    url: hookUrl,
    secret_token: webhookSecret,
    allowed_updates: ["message", "callback_query"],
    max_connections: 20,
    drop_pending_updates: false
  });
  if (!setRes.ok) {
    return { ok: false, error: setRes.description || "setWebhook failed" };
  }
  await tgApi(botToken, "setMyCommands", { commands: BOT_COMMANDS });
  return { ok: true, webhookUrl: hookUrl };
}
async function deleteTelegramWebhook(env) {
  const { botToken } = await resolveTelegramCreds(env);
  if (!botToken) return { ok: false, error: "Telegram Bot Token is not configured." };
  const res = await tgApi(botToken, "deleteWebhook", { drop_pending_updates: false });
  return res.ok ? { ok: true } : { ok: false, error: res.description || "deleteWebhook failed" };
}
async function sendTelegramTestPing(env) {
  const { botToken, ownerId } = await resolveTelegramCreds(env);
  if (!botToken || !ownerId) return { ok: false, error: "Configure Telegram Bot Token & numeric Chat ID first." };
  const res = await tgApi(botToken, "sendMessage", {
    chat_id: ownerId,
    text: "\u2705 <b>Squash Bot connected!</b>\nForward any large video (up to 2 GB free / 4 GB Premium) or paste links right here.\nTap /menu anytime to pick Bunkr albums, presets & tune settings.",
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: [[{ text: "\u{1F3AC} Open Inbox Panel", callback_data: "p:main" }]] }
  });
  return res.ok ? { ok: true } : { ok: false, error: res.description || "Failed to send test message" };
}
async function reassignSingleJobAlbum(env, jobId, album) {
  const row = await env.DB.prepare("SELECT id, status FROM jobs WHERE id = ?").bind(jobId).first();
  if (!row) return { ok: false, error: "Job not found" };
  if (["completed", "failed", "cancelled"].includes(row.status)) {
    return { ok: false, error: `Job already ${row.status}` };
  }
  await env.DB.prepare("UPDATE jobs SET album_id = ?, album_name = ?, album_url = ?, updated_at = ? WHERE id = ?").bind(album.id, album.name, album.url, nowIso(), jobId).run();
  const pRow = await env.DB.prepare("SELECT payload_enc FROM job_payloads WHERE id = ? AND kind = 'job'").bind(jobId).first();
  if (pRow?.payload_enc) {
    try {
      const dec = await decryptPayloadAesGcm(pRow.payload_enc, env.PAYLOAD_SECRET);
      dec.album_id = album.id;
      dec.album_name = album.name;
      dec.album_url = album.url;
      const reEnc = await encryptPayloadAesGcm(dec, env.PAYLOAD_SECRET);
      await env.DB.prepare("UPDATE job_payloads SET payload_enc = ? WHERE id = ? AND kind = 'job'").bind(reEnc, jobId).run();
    } catch {
    }
  }
  return { ok: true, status: row.status };
}

// functions/api/[[route]].ts
function withCookie(resp, cookieHeader) {
  if (!cookieHeader) return resp;
  const headers = new Headers(resp.headers);
  headers.append("Set-Cookie", cookieHeader);
  return new Response(resp.body, { status: resp.status, statusText: resp.statusText, headers });
}
async function readJsonBody(request) {
  try {
    return await request.json();
  } catch {
    throw new Error("Invalid JSON request body");
  }
}
async function listCustomPresets(env) {
  const { results } = await env.DB.prepare("SELECT * FROM presets ORDER BY updated_at DESC").all();
  return (results || []).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    description: String(r.description || ""),
    badge: String(r.badge || "Custom"),
    estLabel: "Custom",
    builtIn: false,
    config: { ...BASE_ENCODER_CONFIG, ...safeJsonParse(r.config_json, {}) }
  }));
}
async function reconcileActiveJobs(env) {
  const staleCutoff = new Date(Date.now() - 45e3).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT id, batch_id, status, gh_run_id, created_at, updated_at
     FROM jobs
     WHERE status NOT IN ('completed','failed','cancelled') AND updated_at < ?
     ORDER BY created_at DESC LIMIT 60`
  ).bind(staleCutoff).all();
  if (!results?.length) return;
  const checkedRuns = /* @__PURE__ */ new Map();
  const batchRunCache = /* @__PURE__ */ new Map();
  let anyActiveGhRun = null;
  for (const job of results) {
    let runId = job.gh_run_id;
    if (!runId && job.batch_id) {
      let sib = batchRunCache.get(job.batch_id);
      if (sib === void 0) {
        const row = await env.DB.prepare(
          "SELECT gh_run_id, gh_run_url FROM jobs WHERE batch_id = ? AND gh_run_id IS NOT NULL LIMIT 1"
        ).bind(job.batch_id).first();
        sib = row?.gh_run_id ? { gh_run_id: row.gh_run_id, gh_run_url: row.gh_run_url ?? null } : null;
        batchRunCache.set(job.batch_id, sib);
      }
      if (sib) {
        runId = sib.gh_run_id;
        await env.DB.prepare(
          `UPDATE jobs SET gh_run_id = ?, gh_run_url = COALESCE(gh_run_url, ?),
           stage_label = CASE WHEN status = 'queued' THEN 'Waiting for open runner slot...' ELSE stage_label END
           WHERE id = ? AND gh_run_id IS NULL`
        ).bind(sib.gh_run_id, sib.gh_run_url, job.id).run();
      }
    }
    if (runId) {
      let run = checkedRuns.get(runId);
      if (run === void 0) {
        run = await getWorkflowRun(env, runId);
        checkedRuns.set(runId, run);
      }
      if (run && run.status === "completed") {
        const finalStatus = run.conclusion === "cancelled" ? "cancelled" : "failed";
        const durSec = Math.max(
          1,
          Math.round((new Date(run.updated_at).getTime() - new Date(run.created_at).getTime()) / 1e3)
        );
        const msg = run.conclusion === "cancelled" ? "Workflow cancelled on GitHub Actions." : run.conclusion === "timed_out" ? "Exceeded GitHub Actions 6-hour maximum job timeout." : `GitHub Actions job ended (${run.conclusion || "unknown"}) without reporting completion.`;
        await env.DB.prepare(
          `UPDATE jobs SET status = ?, stage_label = ?, error_message = COALESCE(error_message, ?),
           gh_duration_sec = COALESCE(gh_duration_sec, ?), updated_at = ?, completed_at = ?
           WHERE id = ? AND status NOT IN ('completed','failed','cancelled')`
        ).bind(finalStatus, finalStatus === "cancelled" ? "Cancelled" : "Failed", msg, durSec, nowIso(), nowIso(), job.id).run();
        await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(job.id).run();
      }
    } else {
      const ageMs = Date.now() - new Date(job.created_at).getTime();
      if (ageMs > 15 * 6e4) {
        if (anyActiveGhRun === null) {
          const recent = await listRecentRuns(env, 15).catch(() => null);
          anyActiveGhRun = recent === null ? true : recent.some((r) => ["queued", "in_progress", "waiting", "pending", "requested"].includes(r.status));
        }
        if (!anyActiveGhRun) {
          await env.DB.prepare(
            `UPDATE jobs SET status = 'failed', stage_label = 'Failed',
             error_message = 'Runner did not start or check in within 15 minutes (no active GitHub Actions run found).',
             updated_at = ?, completed_at = ?
             WHERE id = ? AND status = 'queued'`
          ).bind(nowIso(), nowIso(), job.id).run();
          await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(job.id).run();
        }
      }
    }
  }
}
var RUN_RETENTION_HOURS = 48;
var RUN_SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1e3;
var RUN_SWEEP_MEM_COOLDOWN_MS = 10 * 60 * 1e3;
var lastRunSweepMemMs = 0;
async function purgeCompletedWorkflowRuns(env, opts) {
  const runs = await listRecentRuns(env, 100, "completed");
  const maxAgeMs = Math.max(0, opts.maxAgeHours) * 36e5;
  const cutoffMs = Date.now() - maxAgeMs;
  const eligible = runs.filter((r) => {
    if (r.status !== "completed") return false;
    const finishedMs = Date.parse(r.updated_at || r.created_at);
    return Number.isFinite(finishedMs) && finishedMs <= cutoffMs;
  }).sort((a, b) => Date.parse(a.updated_at || a.created_at) - Date.parse(b.updated_at || b.created_at));
  const kept = Math.max(0, runs.length - eligible.length);
  const batch = eligible.slice(0, Math.max(1, opts.limit));
  const remaining = Math.max(0, eligible.length - batch.length);
  const deletedRunIds = [];
  let failed = 0;
  let firstErrorStatus = null;
  for (let i = 0; i < batch.length; i += 5) {
    const chunk = batch.slice(i, i + 5);
    const results = await Promise.all(
      chunk.map(async (r) => ({ id: r.id, res: await deleteWorkflowRun(env, r.id).catch(() => ({ ok: false, status: 0 })) }))
    );
    for (const item of results) {
      if (item.res.ok) {
        deletedRunIds.push(item.id);
      } else {
        failed += 1;
        if (firstErrorStatus === null && item.res.status) firstErrorStatus = item.res.status;
      }
    }
  }
  if (deletedRunIds.length > 0) {
    const stmts = deletedRunIds.map(
      (rid) => env.DB.prepare("UPDATE jobs SET log_purged = 1, gh_run_url = NULL WHERE gh_run_id = ?").bind(rid)
    );
    await env.DB.batch(stmts);
  }
  if (opts.maxAgeHours === 0 && remaining === 0 && failed === 0 && runs.length < 100) {
    await env.DB.prepare(
      `UPDATE jobs
       SET log_purged = 1, gh_run_url = NULL
       WHERE status IN ('completed','failed','cancelled')
         AND gh_run_id IS NOT NULL
         AND (gh_run_url IS NOT NULL OR COALESCE(log_purged, 0) = 0)
         AND gh_run_id NOT IN (
           SELECT gh_run_id FROM jobs
           WHERE gh_run_id IS NOT NULL AND status NOT IN ('completed','failed','cancelled')
         )`
    ).run();
  }
  return { deleted: deletedRunIds.length, failed, kept, remaining, firstErrorStatus };
}
async function maybeAutoPurgeOldRuns(env) {
  const now = Date.now();
  if (now - lastRunSweepMemMs < RUN_SWEEP_MEM_COOLDOWN_MS) return;
  lastRunSweepMemMs = now;
  const settings = await getAppSettings(env);
  if (!settings.autoPurgeLogs) return;
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'last_run_purge_at'").first();
  const lastIso = row ? safeJsonParse(row.value_json, "") : "";
  const lastMs = lastIso ? Date.parse(lastIso) : 0;
  if (Number.isFinite(lastMs) && lastMs > 0 && now - lastMs < RUN_SWEEP_INTERVAL_MS) return;
  const res = await purgeCompletedWorkflowRuns(env, { maxAgeHours: RUN_RETENTION_HOURS, limit: 25 });
  if (res.remaining === 0 || res.deleted === 0) {
    await saveSettingKey(env, "last_run_purge_at", nowIso());
  } else {
    lastRunSweepMemMs = 0;
  }
}
async function handleWebhook(ctx, path) {
  const { request, env } = ctx;
  const { valid, bodyBytes } = await verifyWebhookRequest(request, env.WEBHOOK_SECRET);
  if (!valid) return errorJson("Invalid webhook signature", 401);
  const td2 = new TextDecoder();
  const mPayload = path.match(/^\/api\/webhook\/payload\/(job|inspect)\/([A-Za-z0-9_-]+)$/);
  if (request.method === "GET" && mPayload) {
    const [, kind, id] = mPayload;
    const row = await env.DB.prepare("SELECT payload_enc, fetch_count FROM job_payloads WHERE id = ? AND kind = ?").bind(id, kind).first();
    if (!row) return errorJson("Payload not found or already consumed", 404);
    if (row.fetch_count >= 5) return errorJson("Payload fetch limit exceeded", 410);
    await env.DB.prepare("UPDATE job_payloads SET fetch_count = fetch_count + 1 WHERE id = ?").bind(id).run();
    return json({ ok: true, payload: row.payload_enc });
  }
  const mDest = path.match(/^\/api\/webhook\/destination\/([A-Za-z0-9_-]+)$/);
  if (request.method === "GET" && mDest) {
    const row = await env.DB.prepare("SELECT album_id, album_name, album_url, status FROM jobs WHERE id = ?").bind(mDest[1]).first();
    if (!row) return errorJson("Job not found", 404);
    return json({
      ok: true,
      album_id: row.album_id ?? null,
      album_name: row.album_name ?? null,
      album_url: row.album_url ?? null,
      status: row.status
    });
  }
  const mTor = path.match(/^\/api\/webhook\/torrent\/([A-Za-z0-9_-]+)$/);
  if (request.method === "GET" && mTor) {
    const row = await env.DB.prepare("SELECT torrent_b64 FROM inspections WHERE id = ?").bind(mTor[1]).first();
    if (!row?.torrent_b64) return errorJson("Torrent file not cached", 404);
    const bytes = fromBase64(row.torrent_b64);
    return new Response(bytes, {
      status: 200,
      headers: { "Content-Type": "application/x-bittorrent", "Cache-Control": "no-store" }
    });
  }
  if (request.method === "POST" && path === "/api/webhook/progress") {
    const d = JSON.parse(td2.decode(bodyBytes) || "{}");
    const jobId = String(d.job_id || "");
    if (!jobId) return errorJson("Missing job_id");
    const sets = ["updated_at = ?"];
    const vals = [nowIso()];
    const add = (col, val) => {
      if (val !== void 0) {
        sets.push(`${col} = ?`);
        vals.push(val);
      }
    };
    add("status", d.status);
    add("stage_label", d.stage_label);
    add("progress_pct", typeof d.progress_pct === "number" ? d.progress_pct : void 0);
    add("speed_text", d.speed_text === null ? null : d.speed_text !== void 0 ? String(d.speed_text) : void 0);
    add("eta_sec", d.eta_sec === null ? null : typeof d.eta_sec === "number" ? d.eta_sec : void 0);
    add("current_file_index", typeof d.current_file_index === "number" ? d.current_file_index : void 0);
    add("total_files_count", typeof d.total_files_count === "number" ? d.total_files_count : void 0);
    add("gh_run_id", typeof d.gh_run_id === "number" ? d.gh_run_id : void 0);
    add("gh_run_url", typeof d.gh_run_url === "string" ? d.gh_run_url : void 0);
    add("runner_cores", typeof d.runner_cores === "number" ? d.runner_cores : void 0);
    add("disk_cleaned", typeof d.disk_cleaned === "boolean" ? d.disk_cleaned ? 1 : 0 : void 0);
    add("input_size_bytes", typeof d.input_size_bytes === "number" ? d.input_size_bytes : void 0);
    add("duration_sec", typeof d.duration_sec === "number" ? d.duration_sec : void 0);
    if (d.input_info) add("input_info_json", JSON.stringify(d.input_info));
    if (d.probe_est) add("probe_est_json", JSON.stringify(d.probe_est));
    vals.push(jobId);
    await env.DB.prepare(
      `UPDATE jobs SET ${sets.join(", ")} WHERE id = ? AND status NOT IN ('completed','failed','cancelled')`
    ).bind(...vals).run();
    return json({ ok: true });
  }
  if (request.method === "POST" && path === "/api/webhook/job") {
    const d = JSON.parse(td2.decode(bodyBytes) || "{}");
    const jobId = String(d.job_id || "");
    if (!jobId) return errorJson("Missing job_id");
    const status = d.status === "completed" ? "completed" : "failed";
    const ts = nowIso();
    const files = Array.isArray(d.files) ? d.files : [];
    const albumSynced = d.album_synced === true;
    await env.DB.prepare(
      `UPDATE jobs SET
        status = ?,
        stage_label = ?,
        progress_pct = ?,
        speed_text = NULL,
        eta_sec = NULL,
        disk_cleaned = COALESCE(?, disk_cleaned),
        runner_cores = COALESCE(?, runner_cores),
        input_size_bytes = COALESCE(?, input_size_bytes),
        output_size_bytes = COALESCE(?, output_size_bytes),
        duration_sec = COALESCE(?, duration_sec),
        input_info_json = COALESCE(?, input_info_json),
        output_info_json = COALESCE(?, output_info_json),
        probe_est_json = COALESCE(?, probe_est_json),
        destination = COALESCE(?, destination),
        release_tag = COALESCE(?, release_tag),
        album_id = CASE WHEN ? = 1 THEN ? ELSE COALESCE(?, album_id) END,
        album_name = CASE WHEN ? = 1 THEN ? ELSE COALESCE(?, album_name) END,
        album_url = CASE WHEN ? = 1 THEN ? ELSE COALESCE(?, album_url) END,
        gh_run_id = COALESCE(?, gh_run_id),
        gh_run_url = COALESCE(?, gh_run_url),
        gh_duration_sec = COALESCE(?, gh_duration_sec),
        warnings_json = ?,
        error_message = ?,
        updated_at = ?,
        completed_at = ?
       WHERE id = ?`
    ).bind(
      status,
      String(d.stage_label || (status === "completed" ? "Completed" : "Failed")),
      status === "completed" ? 100 : Number(d.progress_pct || 0),
      typeof d.disk_cleaned === "boolean" ? d.disk_cleaned ? 1 : 0 : null,
      typeof d.runner_cores === "number" ? d.runner_cores : null,
      typeof d.input_size_bytes === "number" ? d.input_size_bytes : null,
      typeof d.output_size_bytes === "number" ? d.output_size_bytes : null,
      typeof d.duration_sec === "number" ? d.duration_sec : null,
      d.input_info ? JSON.stringify(d.input_info) : null,
      d.output_info ? JSON.stringify(d.output_info) : null,
      d.probe_est ? JSON.stringify(d.probe_est) : null,
      typeof d.destination === "string" ? d.destination : null,
      typeof d.release_tag === "string" ? d.release_tag : null,
      albumSynced ? 1 : 0,
      d.album_id ? String(d.album_id) : null,
      d.album_id ? String(d.album_id) : null,
      albumSynced ? 1 : 0,
      d.album_name ? String(d.album_name) : null,
      d.album_name ? String(d.album_name) : null,
      albumSynced ? 1 : 0,
      d.album_url ? String(d.album_url) : null,
      d.album_url ? String(d.album_url) : null,
      typeof d.gh_run_id === "number" ? d.gh_run_id : null,
      typeof d.gh_run_url === "string" ? d.gh_run_url : null,
      typeof d.gh_duration_sec === "number" ? d.gh_duration_sec : null,
      JSON.stringify(Array.isArray(d.warnings) ? d.warnings : []),
      d.error_message ? String(d.error_message).slice(0, 1e3) : null,
      ts,
      ts,
      jobId
    ).run();
    if (files.length > 0) {
      await env.DB.prepare("DELETE FROM job_files WHERE job_id = ?").bind(jobId).run();
      const stmts = files.map(
        (f, i) => env.DB.prepare(
          `INSERT INTO job_files (id, job_id, file_name, original_name, input_size_bytes, output_size_bytes,
           duration_sec, url, album_url, destination, part_index, part_total, skipped_reencode, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          randomId("jf"),
          jobId,
          String(f.file_name || `file_${i + 1}`),
          f.original_name ? String(f.original_name) : null,
          typeof f.input_size_bytes === "number" ? f.input_size_bytes : null,
          typeof f.output_size_bytes === "number" ? f.output_size_bytes : null,
          typeof f.duration_sec === "number" ? f.duration_sec : null,
          String(f.url || ""),
          f.album_url ? String(f.album_url) : null,
          f.destination === "github_release" || f.destination === "telegram" || f.destination === "both" ? f.destination : "bunkr",
          Number(f.part_index || 1),
          Number(f.part_total || 1),
          Number(f.skipped_reencode || 0),
          ts
        )
      );
      await env.DB.batch(stmts);
    }
    await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(jobId).run();
    const jobRow = await env.DB.prepare("SELECT title, album_name, album_url, gh_run_id, destination, config_json FROM jobs WHERE id = ?").bind(jobId).first();
    const jobCfg = safeJsonParse(jobRow?.config_json, {});
    const targetChatId = jobCfg.tgMeta?.chatId ? String(jobCfg.tgMeta.chatId).trim() : null;
    const settings = await getAppSettings(env);
    ctx.waitUntil(
      (async () => {
        await sendCompletionNotifications(
          settings,
          {
            jobId,
            title: jobRow?.title || jobId,
            status,
            inputBytes: typeof d.input_size_bytes === "number" ? d.input_size_bytes : null,
            outputBytes: typeof d.output_size_bytes === "number" ? d.output_size_bytes : null,
            firstUrl: files[0]?.url ? String(files[0].url) : null,
            albumUrl: d.album_url || jobRow?.album_url || null,
            albumName: d.album_name || jobRow?.album_name || null,
            error: d.error_message ? String(d.error_message) : null,
            fileCount: files.length,
            durationWallSec: typeof d.gh_duration_sec === "number" ? d.gh_duration_sec : null,
            destination: (typeof d.destination === "string" ? d.destination : jobRow?.destination) || "bunkr",
            telegramDelivered: Boolean(d.telegram_delivered),
            targetChatId
          },
          { botToken: env.TG_BOT_TOKEN, chatId: env.TG_OWNER_ID }
        );
      })()
    );
    return json({ ok: true });
  }
  if (request.method === "POST" && path === "/api/webhook/tg-lease") {
    const d = JSON.parse(td2.decode(bodyBytes) || "{}");
    const action = String(d.action || "acquire");
    const jid = String(d.job_id || "").trim().slice(0, 64);
    if (!jid) return errorJson("Missing job_id");
    const ttlMs = Math.max(60, Math.min(600, Number(d.ttl_sec || 240))) * 1e3;
    const MAX_TG_SLOTS = 3;
    const TG_LOGIN_STAGGER_MS = 6e3;
    const initJson = '{"slots":[],"lastAcquireAt":0}';
    await env.DB.prepare(
      `INSERT OR IGNORE INTO settings (key, value_json, updated_at) VALUES ('tg_mtproto_lease', ?, datetime('now'))`
    ).bind(initJson).run();
    const parseLease = (raw, nowMs) => {
      const obj = safeJsonParse(raw, {});
      let slots = [];
      if (Array.isArray(obj.slots)) {
        slots = obj.slots.filter((s) => s && typeof s.holder === "string" && s.holder && Number(s.expiresAt) > nowMs);
      } else if (obj.holder && Number(obj.expiresAt || 0) > nowMs) {
        slots = [{ holder: String(obj.holder), expiresAt: Number(obj.expiresAt) }];
      }
      return { slots, lastAcquireAt: Number(obj.lastAcquireAt || 0) };
    };
    for (let attempt = 0; attempt < 6; attempt++) {
      const now = Date.now();
      const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'tg_mtproto_lease'").first();
      const rawVal = row?.value_json ?? initJson;
      const cur = parseLease(rawVal, now);
      if (action === "release") {
        const nextSlots2 = cur.slots.filter((s) => s.holder !== jid);
        if (nextSlots2.length === cur.slots.length) {
          return json({ ok: true, released: true });
        }
        const nextJson2 = JSON.stringify({ slots: nextSlots2, lastAcquireAt: cur.lastAcquireAt });
        const upd2 = await env.DB.prepare(
          "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = 'tg_mtproto_lease' AND value_json = ?"
        ).bind(nextJson2, nowIso(), rawVal).run();
        if (Number(upd2.meta?.changes || 0) > 0) {
          return json({ ok: true, released: true });
        }
        continue;
      }
      if (action === "renew") {
        const idx = cur.slots.findIndex((s) => s.holder === jid);
        if (idx < 0) return json({ ok: true, acquired: false });
        const nextSlots2 = cur.slots.map((s) => s.holder === jid ? { holder: jid, expiresAt: now + ttlMs } : s);
        const nextJson2 = JSON.stringify({ slots: nextSlots2, lastAcquireAt: cur.lastAcquireAt });
        const upd2 = await env.DB.prepare(
          "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = 'tg_mtproto_lease' AND value_json = ?"
        ).bind(nextJson2, nowIso(), rawVal).run();
        if (Number(upd2.meta?.changes || 0) > 0) {
          return json({ ok: true, acquired: true, expiresAt: now + ttlMs, activeSlots: nextSlots2.length, maxSlots: MAX_TG_SLOTS });
        }
        continue;
      }
      const existing = cur.slots.find((s) => s.holder === jid);
      if (existing) {
        const nextSlots2 = cur.slots.map((s) => s.holder === jid ? { holder: jid, expiresAt: now + ttlMs } : s);
        const nextJson2 = JSON.stringify({ slots: nextSlots2, lastAcquireAt: cur.lastAcquireAt });
        const upd2 = await env.DB.prepare(
          "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = 'tg_mtproto_lease' AND value_json = ?"
        ).bind(nextJson2, nowIso(), rawVal).run();
        if (Number(upd2.meta?.changes || 0) > 0) {
          return json({ ok: true, acquired: true, retryAfterSec: 0, activeSlots: nextSlots2.length, maxSlots: MAX_TG_SLOTS });
        }
        continue;
      }
      if (cur.slots.length >= MAX_TG_SLOTS) {
        return json({ ok: true, acquired: false, retryAfterSec: 8, activeSlots: cur.slots.length, maxSlots: MAX_TG_SLOTS });
      }
      const sinceLast = now - cur.lastAcquireAt;
      if (cur.slots.length > 0 && sinceLast < TG_LOGIN_STAGGER_MS) {
        const waitSec = Math.max(2, Math.ceil((TG_LOGIN_STAGGER_MS - sinceLast) / 1e3));
        return json({ ok: true, acquired: false, retryAfterSec: waitSec, activeSlots: cur.slots.length, maxSlots: MAX_TG_SLOTS });
      }
      const nextSlots = [...cur.slots, { holder: jid, expiresAt: now + ttlMs }];
      const nextJson = JSON.stringify({ slots: nextSlots, lastAcquireAt: now });
      const upd = await env.DB.prepare(
        "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = 'tg_mtproto_lease' AND value_json = ?"
      ).bind(nextJson, nowIso(), rawVal).run();
      if (Number(upd.meta?.changes || 0) > 0) {
        return json({ ok: true, acquired: true, retryAfterSec: 0, activeSlots: nextSlots.length, maxSlots: MAX_TG_SLOTS });
      }
    }
    return json({ ok: true, acquired: false, retryAfterSec: 4 });
  }
  if (request.method === "POST" && path === "/api/webhook/inspect") {
    const d = JSON.parse(td2.decode(bodyBytes) || "{}");
    const inspId = String(d.inspection_id || "");
    if (!inspId) return errorJson("Missing inspection_id");
    const status = d.status === "ready" ? "ready" : "failed";
    await env.DB.prepare(
      `UPDATE inspections SET
        status = ?,
        source_type = COALESCE(?, source_type),
        title = COALESCE(?, title),
        gh_run_id = COALESCE(?, gh_run_id),
        files_json = COALESCE(?, files_json),
        torrent_b64 = COALESCE(?, torrent_b64),
        total_size_bytes = COALESCE(?, total_size_bytes),
        error_message = ?,
        updated_at = ?
       WHERE id = ?`
    ).bind(
      status,
      typeof d.source_type === "string" ? d.source_type : null,
      typeof d.title === "string" ? d.title : null,
      typeof d.gh_run_id === "number" ? d.gh_run_id : null,
      Array.isArray(d.files) ? JSON.stringify(d.files) : null,
      typeof d.torrent_b64 === "string" ? d.torrent_b64 : null,
      typeof d.total_size_bytes === "number" ? d.total_size_bytes : null,
      d.error_message ? String(d.error_message).slice(0, 800) : null,
      nowIso(),
      inspId
    ).run();
    await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(inspId).run();
    return json({ ok: true });
  }
  return errorJson("Unknown webhook route", 404);
}
var onRequest = async (ctx) => {
  const { request, env } = ctx;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  try {
    if (path.startsWith("/api/webhook/")) {
      return await handleWebhook(ctx, path);
    }
    if (path === "/api/telegram/webhook" && request.method === "POST") {
      return await handleTelegramWebhook(env, request, {
        waitUntil: (p) => ctx.waitUntil(p),
        reconcileActiveJobs,
        purgeCompletedRuns: async (e) => {
          const r = await purgeCompletedWorkflowRuns(e, { maxAgeHours: 0, limit: 50 });
          if (r.remaining === 0) {
            await saveSettingKey(e, "last_run_purge_at", nowIso()).catch(() => {
            });
            lastRunSweepMemMs = Date.now();
          }
          return { deleted: r.deleted, failed: r.failed, remaining: r.remaining };
        },
        listCustomPresets,
        retryJobById: async (e, origId) => {
          const orig = await e.DB.prepare("SELECT * FROM jobs WHERE id = ?").bind(origId).first();
          if (!orig) return { ok: false, error: "Job not found" };
          const nextCfg = {
            ...BASE_ENCODER_CONFIG,
            ...safeJsonParse(orig.config_json, {})
          };
          const appSettings = await getAppSettings(e);
          const newId = randomId("j");
          const ts = nowIso();
          const delivery = nextCfg.delivery || (orig.destination === "telegram" || orig.destination === "both" ? orig.destination : "bunkr");
          await e.DB.prepare(
            `INSERT INTO jobs (id, title, source_url, source_url_hash, source_type, status, stage_label,
             progress_pct, preset_id, preset_name, config_json, album_id, album_name, album_url,
             selected_files, inspection_id, input_size_bytes, destination, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'queued', 'Waiting for GitHub runner...', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            newId,
            String(orig.title),
            String(orig.source_url),
            String(orig.source_url_hash),
            String(orig.source_type),
            String(orig.preset_id),
            String(orig.preset_name),
            JSON.stringify(nextCfg),
            orig.album_id ?? null,
            orig.album_name ?? null,
            orig.album_url ?? null,
            orig.selected_files ?? null,
            orig.inspection_id ?? null,
            orig.input_size_bytes ?? null,
            delivery,
            ts,
            ts
          ).run();
          const enc = await encryptPayloadAesGcm(
            {
              job_id: newId,
              title: String(orig.title),
              source_url: String(orig.source_url),
              source_type: String(orig.source_type),
              config: nextCfg,
              file_names: nextCfg.fileNames || null,
              cookies: null,
              selected_files: orig.selected_files ?? null,
              inspection_id: orig.inspection_id ?? null,
              known_size_bytes: orig.input_size_bytes ?? null,
              album_id: orig.album_id ?? null,
              album_name: orig.album_name ?? null,
              album_url: orig.album_url ?? null,
              delivery,
              tg_meta: nextCfg.tgMeta || null,
              bunkr_chunk_mb: appSettings.bunkrChunkMb || 50
            },
            e.PAYLOAD_SECRET
          );
          await e.DB.prepare("INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)").bind(newId, "job", enc, ts).run();
          await dispatchCompressWorkflow(e, [newId], 1);
          return { ok: true, newJobId: newId, title: String(orig.title) };
        },
        reassignJobAlbum: reassignSingleJobAlbum
      });
    }
    if (path === "/api/auth/status" && request.method === "GET") {
      const sv = await getSessionVersion(env);
      const token = getCookie(request, SESSION_COOKIE_NAME);
      const check = await verifySessionToken(token, sv, env.SESSION_SECRET);
      let refreshCookie = null;
      if (check.valid && check.needsRefresh) {
        const fresh = await createSessionToken(sv, env.SESSION_SECRET);
        refreshCookie = buildSessionCookieHeader(fresh, request.url);
      }
      return withCookie(
        json({ authenticated: check.valid, appName: env.APP_NAME || "Squash" }),
        refreshCookie
      );
    }
    if (path === "/api/auth/login" && request.method === "POST") {
      let password = "";
      const ct = (request.headers.get("Content-Type") || "").toLowerCase();
      if (ct.includes("application/x-www-form-urlencoded") || ct.includes("multipart/form-data")) {
        const fd = await request.formData();
        password = String(fd.get("password") || "");
      } else {
        const body = await readJsonBody(request);
        password = String(body.password || "");
      }
      const ok = password.length > 0 && await verifyPassword(password, env.APP_PASSWORD_HASH);
      if (!ok) {
        await new Promise((r) => setTimeout(r, 450));
        return errorJson("Incorrect password", 401);
      }
      const sv = await getSessionVersion(env);
      const token = await createSessionToken(sv, env.SESSION_SECRET);
      const cookie = buildSessionCookieHeader(token, request.url);
      const accept = request.headers.get("Accept") || "";
      if (ct.includes("application/x-www-form-urlencoded") && accept.includes("text/html")) {
        return new Response(null, {
          status: 303,
          headers: { Location: "/", "Set-Cookie": cookie }
        });
      }
      return withCookie(json({ ok: true, authenticated: true }), cookie);
    }
    if (path === "/api/auth/logout" && request.method === "POST") {
      return withCookie(json({ ok: true }), buildClearCookieHeader(request.url));
    }
    const sessionVersion = await getSessionVersion(env);
    const cookieToken = getCookie(request, SESSION_COOKIE_NAME);
    const verified = await verifySessionToken(cookieToken, sessionVersion, env.SESSION_SECRET);
    if (!verified.valid) {
      return errorJson("Authentication required", 401);
    }
    let slidingCookie = null;
    if (verified.needsRefresh) {
      const fresh = await createSessionToken(sessionVersion, env.SESSION_SECRET);
      slidingCookie = buildSessionCookieHeader(fresh, request.url);
    }
    if (path === "/api/auth/logout-all" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const newVersion = await bumpSessionVersion(env);
      if (body.includeCurrent) {
        return withCookie(json({ ok: true, loggedOut: true }), buildClearCookieHeader(request.url));
      }
      const fresh = await createSessionToken(newVersion, env.SESSION_SECRET);
      return withCookie(json({ ok: true, loggedOut: false }), buildSessionCookieHeader(fresh, request.url));
    }
    if (path === "/api/bootstrap" && request.method === "GET") {
      const [appSettings, composerState, customPresets, albums, bunkrHealth, repoInfo] = await Promise.all([
        getAppSettings(env),
        getComposerState(env),
        listCustomPresets(env),
        bunkrListAlbums(env).catch(() => []),
        bunkrCheck(env),
        getRepoInfo(env)
      ]);
      const stats = await getDashboardStats(env, appSettings.monthlyMinuteBudget);
      return withCookie(
        json({
          ok: true,
          appName: env.APP_NAME || "Squash",
          appSettings,
          composerState,
          customPresets,
          albums,
          stats,
          bunkrHealth,
          repoInfo
        }),
        slidingCookie
      );
    }
    if (path === "/api/settings" && request.method === "GET") {
      return withCookie(json({ ok: true, settings: await getAppSettings(env) }), slidingCookie);
    }
    if (path === "/api/settings" && request.method === "PUT") {
      const incoming = await readJsonBody(request);
      const current = await getAppSettings(env);
      const merged = {
        ...DEFAULT_APP_SETTINGS,
        ...current,
        ...incoming,
        monthlyMinuteBudget: Math.max(100, Math.min(1e5, Number(incoming.monthlyMinuteBudget ?? current.monthlyMinuteBudget) || 2e3)),
        bunkrChunkMb: Math.max(10, Math.min(90, Number(incoming.bunkrChunkMb ?? current.bunkrChunkMb) || 50))
      };
      await saveSettingKey(env, "app_settings", merged);
      return withCookie(json({ ok: true, settings: merged }), slidingCookie);
    }
    if (path === "/api/composer-state" && request.method === "GET") {
      return withCookie(json({ ok: true, state: await getComposerState(env) }), slidingCookie);
    }
    if (path === "/api/composer-state" && request.method === "PUT") {
      const incoming = await readJsonBody(request);
      const current = await getComposerState(env);
      const merged = {
        ...DEFAULT_COMPOSER_STATE,
        ...current,
        ...incoming,
        maxParallel: Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Number(incoming.maxParallel ?? current.maxParallel) || 3)),
        config: {
          ...BASE_ENCODER_CONFIG,
          ...current.config,
          ...incoming.config || {}
        }
      };
      await saveSettingKey(env, "composer_state", merged);
      return withCookie(json({ ok: true, state: merged }), slidingCookie);
    }
    if (path === "/api/presets" && request.method === "GET") {
      return withCookie(json({ ok: true, presets: await listCustomPresets(env) }), slidingCookie);
    }
    if (path === "/api/presets" && request.method === "POST") {
      const body = await readJsonBody(request);
      const name = String(body.name || "").trim().slice(0, 60);
      if (!name) return errorJson("Preset name is required");
      const id = randomId("preset");
      const ts = nowIso();
      const cfg = { ...BASE_ENCODER_CONFIG, ...body.config || {} };
      await env.DB.prepare(
        "INSERT INTO presets (id, name, description, badge, config_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).bind(id, name, String(body.description || "").slice(0, 200), String(body.badge || "Custom").slice(0, 24), JSON.stringify(cfg), ts, ts).run();
      return withCookie(
        json({ ok: true, preset: { id, name, description: body.description || "", badge: body.badge || "Custom", estLabel: "Custom", builtIn: false, config: cfg } }),
        slidingCookie
      );
    }
    const mPreset = path.match(/^\/api\/presets\/([A-Za-z0-9_-]+)$/);
    if (mPreset && request.method === "PUT") {
      const body = await readJsonBody(request);
      const cfg = { ...BASE_ENCODER_CONFIG, ...body.config || {} };
      await env.DB.prepare(
        "UPDATE presets SET name = COALESCE(?, name), description = COALESCE(?, description), badge = COALESCE(?, badge), config_json = ?, updated_at = ? WHERE id = ?"
      ).bind(body.name?.trim().slice(0, 60) || null, body.description?.slice(0, 200) ?? null, body.badge?.slice(0, 24) ?? null, JSON.stringify(cfg), nowIso(), mPreset[1]).run();
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (mPreset && request.method === "DELETE") {
      await env.DB.prepare("DELETE FROM presets WHERE id = ?").bind(mPreset[1]).run();
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (path === "/api/preflight" && request.method === "POST") {
      const body = await readJsonBody(request);
      const urls = (body.urls || []).map((u) => String(u).trim()).filter(Boolean).slice(0, 25);
      if (!urls.length) return errorJson("Provide at least one URL");
      const [bunkrHealth, items] = await Promise.all([
        bunkrCheck(env),
        Promise.all(
          urls.map(
            (u) => runPreflightForUrl(env, u, {
              referer: body.referer,
              userAgent: body.userAgent,
              cookie: body.cookie,
              sourceOverride: body.sourceOverride
            })
          )
        )
      ]);
      return withCookie(json({ ok: true, bunkrHealth, items }), slidingCookie);
    }
    if (path === "/api/inspect/torrent-upload" && request.method === "POST") {
      const ct = (request.headers.get("Content-Type") || "").toLowerCase();
      let bytes;
      let fileName = "uploaded.torrent";
      if (ct.includes("multipart/form-data")) {
        const fd = await request.formData();
        const f = fd.get("file");
        if (!f || typeof f !== "object" || !("arrayBuffer" in f)) return errorJson("Missing .torrent file");
        const fileObj = f;
        fileName = fileObj.name || fileName;
        bytes = new Uint8Array(await fileObj.arrayBuffer());
      } else {
        const body = await readJsonBody(request);
        if (!body.dataB64) return errorJson("Missing torrent base64 data");
        fileName = body.name || fileName;
        bytes = fromBase64(body.dataB64);
      }
      if (bytes.byteLength > 2e6) return errorJson(".torrent file must be under 2 MB");
      const parsed = parseTorrentBytes(bytes);
      const id = randomId("insp");
      const ts = nowIso();
      await env.DB.prepare(
        `INSERT INTO inspections (id, source_url, source_type, title, status, files_json, torrent_b64, total_size_bytes, created_at, updated_at)
         VALUES (?, ?, 'torrent', ?, 'ready', ?, ?, ?, ?, ?)`
      ).bind(id, `torrent://${fileName}`, parsed.name, JSON.stringify(parsed.files), toBase64(bytes), parsed.totalSizeBytes, ts, ts).run();
      return withCookie(
        json({
          ok: true,
          inspection: {
            id,
            source_url: `torrent://${fileName}`,
            source_type: "torrent",
            title: parsed.name,
            status: "ready",
            total_size_bytes: parsed.totalSizeBytes,
            files: parsed.files
          }
        }),
        slidingCookie
      );
    }
    if (path === "/api/inspect/remote" && request.method === "POST") {
      const body = await readJsonBody(request);
      const targetUrl = String(body.url || "").trim();
      if (!targetUrl) return errorJson("URL is required");
      const stype = classifySourceUrl(targetUrl, body.sourceType || "auto");
      const id = randomId("insp");
      const ts = nowIso();
      await env.DB.prepare(
        `INSERT INTO inspections (id, source_url, source_type, title, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'queued', ?, ?)`
      ).bind(id, targetUrl, stype, filenameFromUrl(targetUrl), ts, ts).run();
      const enc = await encryptPayloadAesGcm(
        {
          source_url: targetUrl,
          source_type: stype,
          config: { referer: body.referer || "", userAgent: body.userAgent || "", sourceOverride: body.sourceType || "auto" },
          cookies: body.cookies || null
        },
        env.PAYLOAD_SECRET
      );
      await env.DB.prepare("INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)").bind(id, "inspect", enc, ts).run();
      try {
        await dispatchInspectWorkflow(env, id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to dispatch inspect workflow";
        await env.DB.prepare("UPDATE inspections SET status = 'failed', error_message = ?, updated_at = ? WHERE id = ?").bind(msg, nowIso(), id).run();
        await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(id).run();
        return errorJson(msg, 502);
      }
      return withCookie(json({ ok: true, id, status: "queued" }), slidingCookie);
    }
    const mInsp = path.match(/^\/api\/inspect\/([A-Za-z0-9_-]+)$/);
    if (mInsp && request.method === "GET") {
      const row = await env.DB.prepare(
        "SELECT id, source_url, source_type, title, status, gh_run_id, files_json, total_size_bytes, error_message, created_at, updated_at FROM inspections WHERE id = ?"
      ).bind(mInsp[1]).first();
      if (!row) return errorJson("Inspection not found", 404);
      if (row.status === "queued" || row.status === "running") {
        const ageMs = Date.now() - new Date(String(row.created_at)).getTime();
        if (ageMs > 11 * 6e4) {
          await env.DB.prepare("UPDATE inspections SET status = 'failed', error_message = 'Inspection timed out after 11 minutes.', updated_at = ? WHERE id = ?").bind(nowIso(), mInsp[1]).run();
          row.status = "failed";
          row.error_message = "Inspection timed out after 11 minutes.";
        }
      }
      return withCookie(
        json({
          ok: true,
          inspection: {
            id: row.id,
            source_url: row.source_url,
            source_type: row.source_type,
            title: row.title,
            status: row.status,
            total_size_bytes: row.total_size_bytes,
            error_message: row.error_message,
            files: safeJsonParse(row.files_json, []),
            created_at: row.created_at
          }
        }),
        slidingCookie
      );
    }
    if (path === "/api/jobs" && request.method === "GET") {
      if (url.searchParams.get("reconcile") !== "0") {
        await reconcileActiveJobs(env).catch(() => {
        });
        await maybeAutoPurgeOldRuns(env).catch(() => {
        });
      }
      const statusFilter = (url.searchParams.get("status") || "all").toLowerCase();
      const q = (url.searchParams.get("q") || "").trim().toLowerCase();
      const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit") || 80)));
      const where = [];
      const binds = [];
      if (statusFilter === "active") {
        where.push("status NOT IN ('completed','failed','cancelled')");
      } else if (statusFilter === "completed" || statusFilter === "failed" || statusFilter === "cancelled") {
        where.push("status = ?");
        binds.push(statusFilter);
      }
      if (q) {
        where.push("(LOWER(title) LIKE ? OR LOWER(source_url) LIKE ? OR LOWER(COALESCE(album_name, '')) LIKE ?)");
        binds.push(`%${q}%`, `%${q}%`, `%${q}%`);
      }
      const sql = `SELECT * FROM jobs ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC LIMIT ?`;
      binds.push(limit);
      const { results: jobRows } = await env.DB.prepare(sql).bind(...binds).all();
      const ids = (jobRows || []).map((r) => String(r.id));
      const filesByJob = /* @__PURE__ */ new Map();
      if (ids.length > 0) {
        for (let i = 0; i < ids.length; i += 40) {
          const slice = ids.slice(i, i + 40);
          const placeholders = slice.map(() => "?").join(",");
          const { results: fRows } = await env.DB.prepare(
            `SELECT * FROM job_files WHERE job_id IN (${placeholders}) ORDER BY part_index ASC, created_at ASC`
          ).bind(...slice).all();
          for (const fr of fRows || []) {
            const list = filesByJob.get(fr.job_id) || [];
            list.push(fr);
            filesByJob.set(fr.job_id, list);
          }
        }
      }
      const jobs = (jobRows || []).map((r) => hydrateJobRow(r, filesByJob.get(String(r.id)) || []));
      const appSettings = await getAppSettings(env);
      const stats = await getDashboardStats(env, appSettings.monthlyMinuteBudget);
      return withCookie(json({ ok: true, jobs, stats }), slidingCookie);
    }
    if (path === "/api/jobs" && request.method === "POST") {
      const body = await readJsonBody(request);
      const items = (body.items || []).filter((it) => it && String(it.url || "").trim()).slice(0, 50);
      if (!items.length) return errorJson("Provide at least one source URL or torrent");
      const appSettings = await getAppSettings(env);
      const config = { ...BASE_ENCODER_CONFIG, ...body.config || {} };
      const customPresets = await listCustomPresets(env);
      const presetId = body.presetId || "custom";
      const presetObj = BUILTIN_PRESETS.find((p) => p.id === presetId) || customPresets.find((p) => p.id === presetId);
      const presetName = body.presetName || presetObj?.name || "Custom";
      let albumId = null;
      let albumName = null;
      let albumUrl = null;
      let createdAlbum = null;
      const delivery = config.delivery === "telegram" || config.delivery === "both" ? config.delivery : "bunkr";
      const needsBunkrAlbum = delivery !== "telegram";
      const mode = body.albumMode || "none";
      if (needsBunkrAlbum && mode === "existing" && body.albumId) {
        albumId = String(body.albumId);
        albumName = body.albumName || null;
        albumUrl = body.albumUrl || null;
      } else if (needsBunkrAlbum && (mode === "create_new" || mode === "auto_per_batch")) {
        const autoTitle = mode === "create_new" && body.newAlbumName?.trim() ? body.newAlbumName.trim() : `Batch \xB7 ${items[0].title || filenameFromUrl(items[0].url)}`.slice(0, 80);
        try {
          const created = await bunkrCreateAlbum(env, autoTitle, "Created by Squash Video Compressor", Boolean(body.newAlbumPublic));
          createdAlbum = created;
          albumId = String(created.id);
          albumName = created.name;
          albumUrl = created.url;
        } catch (err) {
          if (!config.fallbackToRelease) {
            return errorJson(`Could not create Bunkr album: ${err instanceof Error ? err.message : "error"}`, 502);
          }
        }
      }
      const batchId = items.length > 1 ? randomId("batch") : null;
      const maxParallel = Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Number(body.maxParallel || 3)));
      const ts = nowIso();
      const createdJobIds = [];
      for (const item of items) {
        const srcUrl = String(item.url).trim();
        const stype = item.sourceType && item.sourceType !== "auto" ? item.sourceType : classifySourceUrl(srcUrl, config.sourceOverride || "auto");
        const itemCustomName = typeof item.customName === "string" ? item.customName.trim().slice(0, 180) : "";
        const cleanFileNames = {};
        if (item.fileNames && typeof item.fileNames === "object") {
          for (const [k, v] of Object.entries(item.fileNames)) {
            const ck = String(k || "").trim().slice(0, 240);
            const cv = typeof v === "string" ? v.trim().slice(0, 180) : "";
            if (ck && cv) cleanFileNames[ck] = cv;
          }
        }
        const hasFileNames = Object.keys(cleanFileNames).length > 0;
        const itemConfig = {
          ...config,
          ...itemCustomName ? { customName: itemCustomName } : {},
          ...hasFileNames ? { fileNames: cleanFileNames } : {}
        };
        const title = (itemCustomName || item.title || config.customName || filenameFromUrl(srcUrl)).trim().slice(0, 160);
        const jobId = randomId("j");
        const urlHash = await sha256Hex(srcUrl);
        await env.DB.prepare(
          `INSERT INTO jobs (id, batch_id, title, source_url, source_url_hash, source_type, status, stage_label,
           progress_pct, preset_id, preset_name, config_json, album_id, album_name, album_url,
           selected_files, inspection_id, input_size_bytes, destination, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'queued', 'Waiting for GitHub runner...', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          jobId,
          batchId,
          title,
          srcUrl,
          urlHash,
          stype,
          presetId,
          presetName,
          JSON.stringify(itemConfig),
          albumId,
          albumName,
          albumUrl,
          item.selectedFiles || null,
          item.inspectionId || null,
          item.knownSizeBytes ?? null,
          delivery,
          ts,
          ts
        ).run();
        const enc = await encryptPayloadAesGcm(
          {
            job_id: jobId,
            title,
            source_url: srcUrl,
            source_type: stype,
            config: itemConfig,
            file_names: hasFileNames ? cleanFileNames : null,
            cookies: body.cookies?.trim() || null,
            selected_files: item.selectedFiles || null,
            inspection_id: item.inspectionId || null,
            known_size_bytes: item.knownSizeBytes ?? null,
            album_id: albumId,
            album_name: albumName,
            album_url: albumUrl,
            delivery,
            tg_meta: itemConfig.tgMeta || null,
            bunkr_chunk_mb: appSettings.bunkrChunkMb || 50
          },
          env.PAYLOAD_SECRET
        );
        await env.DB.prepare("INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)").bind(jobId, "job", enc, ts).run();
        createdJobIds.push(jobId);
      }
      try {
        await dispatchCompressWorkflow(env, createdJobIds, Math.min(maxParallel, createdJobIds.length));
      } catch (err) {
        const msg = err instanceof Error ? err.message : "GitHub workflow dispatch failed";
        for (const jid of createdJobIds) {
          await env.DB.prepare(
            "UPDATE jobs SET status = 'failed', stage_label = 'Dispatch Failed', error_message = ?, updated_at = ?, completed_at = ? WHERE id = ?"
          ).bind(msg, nowIso(), nowIso(), jid).run();
          await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(jid).run();
        }
        return errorJson(msg, 502);
      }
      return withCookie(
        json({
          ok: true,
          batchId,
          jobIds: createdJobIds,
          album: albumId ? { id: albumId, name: albumName, url: albumUrl } : null,
          createdAlbum
        }),
        slidingCookie
      );
    }
    if (path === "/api/jobs/album" && request.method === "PATCH") {
      const body = await readJsonBody(request);
      const jobIds = Array.from(
        new Set((body.jobIds || []).map((id) => String(id || "").trim()).filter((id) => /^[A-Za-z0-9_-]{4,64}$/.test(id)))
      ).slice(0, 100);
      if (!jobIds.length) return errorJson("Select at least one active job");
      const mode = body.albumMode || "none";
      let albumId = null;
      let albumName = null;
      let albumUrl = null;
      let createdAlbum = null;
      if (mode === "existing") {
        const rawId = String(body.albumId || "").trim();
        if (!rawId) return errorJson("Select a target Bunkr album");
        albumId = rawId;
        albumName = body.albumName?.trim() || null;
        albumUrl = body.albumUrl?.trim() || null;
        if (!albumName || !albumUrl) {
          const allAlbums = await bunkrListAlbums(env).catch(() => []);
          const found = allAlbums.find((a) => String(a.id) === rawId);
          if (found) {
            albumName = albumName || found.name;
            albumUrl = albumUrl || found.url;
          }
        }
      } else if (mode === "create_new") {
        const name = (body.newAlbumName || "").trim();
        if (!name) return errorJson("Enter a name for the new Bunkr album");
        try {
          createdAlbum = await bunkrCreateAlbum(env, name, "Created by Squash Video Compressor", Boolean(body.newAlbumPublic));
          albumId = String(createdAlbum.id);
          albumName = createdAlbum.name;
          albumUrl = createdAlbum.url;
        } catch (err) {
          return errorJson(`Could not create Bunkr album: ${err instanceof Error ? err.message : "error"}`, 502);
        }
      }
      const ts = nowIso();
      const updatedIds = [];
      const uploadingIds = [];
      const skippedIds = [];
      for (const jid of jobIds) {
        const row = await env.DB.prepare("SELECT id, status FROM jobs WHERE id = ?").bind(jid).first();
        if (!row || ["completed", "failed", "cancelled"].includes(row.status)) {
          skippedIds.push(jid);
          continue;
        }
        await env.DB.prepare(
          `UPDATE jobs SET album_id = ?, album_name = ?, album_url = ?, updated_at = ?
           WHERE id = ? AND status NOT IN ('completed','failed','cancelled')`
        ).bind(albumId, albumName, albumUrl, ts, jid).run();
        updatedIds.push(jid);
        if (row.status === "uploading") uploadingIds.push(jid);
        const pRow = await env.DB.prepare("SELECT payload_enc FROM job_payloads WHERE id = ? AND kind = ?").bind(jid, "job").first();
        if (pRow?.payload_enc) {
          try {
            const dec = await decryptPayloadAesGcm(pRow.payload_enc, env.PAYLOAD_SECRET);
            dec.album_id = albumId;
            dec.album_name = albumName;
            dec.album_url = albumUrl;
            const reEnc = await encryptPayloadAesGcm(dec, env.PAYLOAD_SECRET);
            await env.DB.prepare("UPDATE job_payloads SET payload_enc = ? WHERE id = ?").bind(reEnc, jid).run();
          } catch {
          }
        }
      }
      return withCookie(
        json({
          ok: true,
          updatedIds,
          uploadingIds,
          skippedIds,
          album: albumId ? { id: albumId, name: albumName, url: albumUrl } : null,
          createdAlbum
        }),
        slidingCookie
      );
    }
    const mCancel = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/cancel$/);
    if (mCancel && request.method === "POST") {
      const row = await env.DB.prepare("SELECT id, gh_run_id, status FROM jobs WHERE id = ?").bind(mCancel[1]).first();
      if (!row) return errorJson("Job not found", 404);
      let ghCancelled = false;
      if (row.gh_run_id) {
        ghCancelled = await cancelWorkflowRun(env, row.gh_run_id).catch(() => false);
      }
      await env.DB.prepare(
        "UPDATE jobs SET status = 'cancelled', stage_label = 'Cancelled', speed_text = NULL, eta_sec = NULL, error_message = 'Cancelled by user', updated_at = ?, completed_at = ? WHERE id = ?"
      ).bind(nowIso(), nowIso(), row.id).run();
      await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(row.id).run();
      return withCookie(json({ ok: true, ghCancelled }), slidingCookie);
    }
    const mRetry = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/retry$/);
    if (mRetry && request.method === "POST") {
      const orig = await env.DB.prepare("SELECT * FROM jobs WHERE id = ?").bind(mRetry[1]).first();
      if (!orig) return errorJson("Job not found", 404);
      const body = await request.json().catch(() => ({}));
      const origCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse(orig.config_json, {}) };
      const nextCfg = { ...origCfg, ...body.config || {} };
      const appSettings = await getAppSettings(env);
      const newId = randomId("j");
      const ts = nowIso();
      const retryDelivery = nextCfg.delivery === "telegram" || nextCfg.delivery === "both" ? nextCfg.delivery : orig.destination === "telegram" || orig.destination === "both" ? orig.destination : "bunkr";
      await env.DB.prepare(
        `INSERT INTO jobs (id, title, source_url, source_url_hash, source_type, status, stage_label,
         progress_pct, preset_id, preset_name, config_json, album_id, album_name, album_url,
         selected_files, inspection_id, input_size_bytes, destination, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'queued', 'Waiting for GitHub runner...', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        newId,
        String(orig.title),
        String(orig.source_url),
        String(orig.source_url_hash),
        String(orig.source_type),
        body.presetId || String(orig.preset_id),
        body.presetName || String(orig.preset_name),
        JSON.stringify(nextCfg),
        orig.album_id ?? null,
        orig.album_name ?? null,
        orig.album_url ?? null,
        orig.selected_files ?? null,
        orig.inspection_id ?? null,
        orig.input_size_bytes ?? null,
        retryDelivery,
        ts,
        ts
      ).run();
      const enc = await encryptPayloadAesGcm(
        {
          job_id: newId,
          title: String(orig.title),
          source_url: String(orig.source_url),
          source_type: String(orig.source_type),
          config: nextCfg,
          file_names: nextCfg.fileNames || null,
          cookies: body.cookies?.trim() || null,
          selected_files: orig.selected_files ?? null,
          inspection_id: orig.inspection_id ?? null,
          known_size_bytes: orig.input_size_bytes ?? null,
          album_id: orig.album_id ?? null,
          album_name: orig.album_name ?? null,
          album_url: orig.album_url ?? null,
          delivery: retryDelivery,
          tg_meta: nextCfg.tgMeta || null,
          bunkr_chunk_mb: appSettings.bunkrChunkMb || 50
        },
        env.PAYLOAD_SECRET
      );
      await env.DB.prepare("INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)").bind(newId, "job", enc, ts).run();
      await dispatchCompressWorkflow(env, [newId], 1);
      return withCookie(json({ ok: true, jobId: newId }), slidingCookie);
    }
    const mDelRel = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/release$/);
    if (mDelRel && request.method === "DELETE") {
      const row = await env.DB.prepare("SELECT release_tag FROM jobs WHERE id = ?").bind(mDelRel[1]).first();
      if (row?.release_tag) {
        await deleteReleaseByTag(env, row.release_tag);
        await env.DB.prepare("UPDATE jobs SET release_tag = NULL, updated_at = ? WHERE id = ?").bind(nowIso(), mDelRel[1]).run();
      }
      return withCookie(json({ ok: true }), slidingCookie);
    }
    const mJob = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)$/);
    if (mJob && request.method === "DELETE") {
      if (url.searchParams.get("deleteRelease") === "1") {
        const row = await env.DB.prepare("SELECT release_tag FROM jobs WHERE id = ?").bind(mJob[1]).first();
        if (row?.release_tag) {
          await deleteReleaseByTag(env, row.release_tag).catch(() => {
          });
        }
      }
      await env.DB.batch([
        env.DB.prepare("DELETE FROM job_files WHERE job_id = ?").bind(mJob[1]),
        env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(mJob[1]),
        env.DB.prepare("DELETE FROM jobs WHERE id = ?").bind(mJob[1])
      ]);
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (path === "/api/bunkr/health" && request.method === "GET") {
      return withCookie(json({ ok: true, health: await bunkrCheck(env) }), slidingCookie);
    }
    if (path === "/api/bunkr/albums" && request.method === "GET") {
      return withCookie(json({ ok: true, albums: await bunkrListAlbums(env) }), slidingCookie);
    }
    if (path === "/api/bunkr/albums" && request.method === "POST") {
      const body = await readJsonBody(request);
      if (!body.name?.trim()) return errorJson("Album name is required");
      const album = await bunkrCreateAlbum(env, body.name, body.description || "", Boolean(body.public));
      return withCookie(json({ ok: true, album }), slidingCookie);
    }
    if (path === "/api/bunkr/uploads" && request.method === "GET") {
      const page = Math.max(0, Number(url.searchParams.get("page") || 0) || 0);
      const data = await bunkrListUploads(env, page);
      return withCookie(json({ ok: true, ...data }), slidingCookie);
    }
    if (path === "/api/bunkr/uploads/delete" && request.method === "POST") {
      const body = await readJsonBody(request);
      if (!body.id || !Number.isInteger(body.id)) return errorJson("Valid file ID is required");
      await bunkrDeleteFile(env, body.id);
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (path === "/api/telegram/status" && request.method === "GET") {
      return withCookie(json({ ok: true, status: await getTelegramBotStatus(env, request.url) }), slidingCookie);
    }
    if (path === "/api/telegram/setup" && request.method === "POST") {
      const res = await registerTelegramWebhook(env, request.url);
      if (!res.ok) return errorJson(res.error || "Webhook setup failed", 400);
      return withCookie(
        json({ ok: true, webhookUrl: res.webhookUrl, status: await getTelegramBotStatus(env, request.url) }),
        slidingCookie
      );
    }
    if (path === "/api/telegram/disconnect" && request.method === "POST") {
      const res = await deleteTelegramWebhook(env);
      if (!res.ok) return errorJson(res.error || "Webhook disconnect failed", 400);
      return withCookie(json({ ok: true, status: await getTelegramBotStatus(env, request.url) }), slidingCookie);
    }
    if (path === "/api/telegram/test" && request.method === "POST") {
      const res = await sendTelegramTestPing(env);
      if (!res.ok) return errorJson(res.error || "Failed to send test ping", 400);
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (path === "/api/telegram/users" && request.method === "GET") {
      const [users, authCfg] = await Promise.all([listTelegramAllowedUsers(env), getTelegramAuthConfig(env)]);
      return withCookie(json({ ok: true, users, allowPasswordLogin: authCfg.allowPasswordLogin }), slidingCookie);
    }
    if (path === "/api/telegram/users" && request.method === "POST") {
      const body = await readJsonBody(request);
      const res = await addTelegramAllowedUser(env, String(body.id || ""), {
        label: typeof body.label === "string" ? body.label : void 0,
        addedVia: "admin"
      });
      if (!res.ok) return errorJson(res.error || "Could not add Telegram user ID", 400);
      return withCookie(json({ ok: true, user: res.user, users: res.users }), slidingCookie);
    }
    if (path === "/api/telegram/users/config" && request.method === "PATCH") {
      const body = await readJsonBody(request);
      const next2 = await setTelegramAuthConfig(env, body.allowPasswordLogin !== false);
      return withCookie(json({ ok: true, ...next2 }), slidingCookie);
    }
    const mTgUser = path.match(/^\/api\/telegram\/users\/(\d{5,16})$/);
    if (mTgUser && request.method === "DELETE") {
      const res = await removeTelegramAllowedUser(env, mTgUser[1]);
      if (!res.ok) return errorJson(res.error || "Could not remove user", 400);
      return withCookie(json({ ok: true, removed: res.removed, users: res.users }), slidingCookie);
    }
    if (path === "/api/telegram/inbox" && request.method === "GET") {
      return withCookie(json({ ok: true, items: await listTelegramInbox(env) }), slidingCookie);
    }
    if (path === "/api/telegram/inbox" && request.method === "DELETE") {
      const cleared = await clearTelegramInbox(env);
      return withCookie(json({ ok: true, cleared }), slidingCookie);
    }
    if (path === "/api/telegram/inbox/start" && request.method === "POST") {
      const body = await readJsonBody(request);
      const config = { ...BASE_ENCODER_CONFIG, ...body.config || {} };
      const customPresets = await listCustomPresets(env);
      const presetId = body.presetId || "custom";
      const presetObj = BUILTIN_PRESETS.find((p) => p.id === presetId) || customPresets.find((p) => p.id === presetId);
      const presetName = body.presetName || presetObj?.name || "Custom";
      const launched = await dispatchTelegramInbox(env, {
        itemIds: body.itemIds,
        presetId,
        presetName,
        config,
        albumMode: body.albumMode || "none",
        albumId: body.albumId || null,
        albumName: body.albumName || null,
        albumUrl: body.albumUrl || null,
        newAlbumName: body.newAlbumName || null,
        newAlbumPublic: Boolean(body.newAlbumPublic),
        maxParallel: Number(body.maxParallel || 4),
        cookies: body.cookies,
        rememberCreatedAlbumInBot: false
      });
      return withCookie(json({ ok: true, ...launched }), slidingCookie);
    }
    const mTgItem = path.match(/^\/api\/telegram\/inbox\/([A-Za-z0-9_-]+)$/);
    if (mTgItem && request.method === "PATCH") {
      const body = await readJsonBody(request);
      const ok = await renameTelegramInboxItem(env, mTgItem[1], String(body.customName || ""));
      if (!ok) return errorJson("Inbox item not found", 404);
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (mTgItem && request.method === "DELETE") {
      const ok = await removeTelegramInboxItem(env, mTgItem[1]);
      if (!ok) return errorJson("Inbox item not found", 404);
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (path === "/api/actions/purge" && request.method === "POST") {
      const raw = await request.text().catch(() => "");
      const parsed = raw.trim() ? safeJsonParse(raw, {}) : {};
      const maxAgeHours = typeof parsed.maxAgeHours === "number" && Number.isFinite(parsed.maxAgeHours) && parsed.maxAgeHours >= 0 ? Math.min(24 * 365, parsed.maxAgeHours) : 0;
      const result = await purgeCompletedWorkflowRuns(env, { maxAgeHours, limit: 50 });
      if (result.deleted === 0 && result.failed > 0) {
        return errorJson(
          `GitHub rejected deleting workflow runs (HTTP ${result.firstErrorStatus || "error"}). Check GITHUB_TOKEN Actions write permission.`,
          502
        );
      }
      if (result.remaining === 0) {
        await saveSettingKey(env, "last_run_purge_at", nowIso()).catch(() => {
        });
        lastRunSweepMemMs = Date.now();
      }
      return withCookie(json({ ok: true, ...result }), slidingCookie);
    }
    if (path === "/api/health/system" && request.method === "GET") {
      await maybeAutoPurgeOldRuns(env).catch(() => {
      });
      const [bunkrHealth, repoInfo, recentRuns, appSettings] = await Promise.all([
        bunkrCheck(env),
        getRepoInfo(env),
        listRecentRuns(env, 8),
        getAppSettings(env)
      ]);
      const stats = await getDashboardStats(env, appSettings.monthlyMinuteBudget);
      return withCookie(json({ ok: true, bunkrHealth, repoInfo, recentRuns, stats }), slidingCookie);
    }
    return errorJson("API endpoint not found", 404);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Internal server error";
    return errorJson(msg, 500);
  }
};

// functions/_lib/d1-rest.ts
var RestPreparedStatement = class _RestPreparedStatement {
  adapter;
  sql;
  params = [];
  constructor(adapter, sql, params = []) {
    this.adapter = adapter;
    this.sql = sql;
    this.params = params;
  }
  bind(...values) {
    const normalized = values.map((v) => v === void 0 ? null : v);
    return new _RestPreparedStatement(this.adapter, this.sql, normalized);
  }
  toSpec() {
    return { sql: this.sql, params: this.params };
  }
  async first(colName) {
    const res = await this.adapter.execOne(this.sql, this.params);
    const row = res.results?.[0];
    if (!row) return null;
    if (colName) return row[colName] ?? null;
    return row;
  }
  async all() {
    const res = await this.adapter.execOne(this.sql, this.params);
    return {
      results: res.results || [],
      success: Boolean(res.success),
      meta: res.meta || {}
    };
  }
  async run() {
    const res = await this.adapter.execOne(this.sql, this.params);
    return {
      results: res.results || [],
      success: Boolean(res.success),
      meta: res.meta || {}
    };
  }
};
var D1RestClient = class {
  endpoint;
  headers;
  constructor(cfg) {
    this.endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfg.accountId)}/d1/database/${encodeURIComponent(cfg.databaseId)}/query`;
    this.headers = { "Content-Type": "application/json" };
    if (cfg.apiToken?.trim()) {
      this.headers.Authorization = `Bearer ${cfg.apiToken.trim()}`;
    } else if (cfg.email?.trim() && cfg.apiKey?.trim()) {
      this.headers["X-Auth-Email"] = cfg.email.trim();
      this.headers["X-Auth-Key"] = cfg.apiKey.trim();
    } else {
      throw new Error("D1 REST adapter requires CLOUDFLARE_API_TOKEN or CLOUDFLARE_EMAIL + CLOUDFLARE_API_KEY");
    }
  }
  async post(payload) {
    const resp = await fetch(this.endpoint, {
      method: "POST",
      headers: this.headers,
      body: JSON.stringify(payload)
    });
    const text = await resp.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`D1 REST HTTP ${resp.status}: ${text.slice(0, 200)}`);
    }
    if (!resp.ok || !data.success) {
      const msg = data.errors?.map((e) => e.message).filter(Boolean).join("; ") || `HTTP ${resp.status}`;
      throw new Error(`D1 REST error: ${msg}`);
    }
    return data.result || [];
  }
  async execOne(sql, params) {
    const body = params.length > 0 ? { sql, params } : { sql };
    const results = await this.post(body);
    return results[0] || { results: [], success: true, meta: {} };
  }
  prepare(sql) {
    return new RestPreparedStatement(this, sql);
  }
  async batch(statements) {
    if (!statements.length) return [];
    const batch = statements.map((st) => {
      const spec = st.toSpec();
      return spec.params.length > 0 ? { sql: spec.sql, params: spec.params } : { sql: spec.sql };
    });
    return this.post({ batch });
  }
};
function createD1RestDatabase(cfg) {
  const client = new D1RestClient(cfg);
  return client;
}

// functions/_lib/vercel-entry.ts
var VERCEL_CTX_SYMBOL = Symbol.for("@vercel/request-context");
function hasVercelRuntimeWaitUntil() {
  const ctxHolder = globalThis[VERCEL_CTX_SYMBOL];
  return typeof ctxHolder?.get?.()?.waitUntil === "function";
}
var maxDuration = 30;
var cachedDb = null;
function getEnv2() {
  const e = process.env;
  if (!cachedDb) {
    const accountId = (e.CLOUDFLARE_ACCOUNT_ID || "").trim();
    const databaseId = (e.D1_DATABASE_ID || "").trim();
    if (!accountId || !databaseId) {
      throw new Error("Missing CLOUDFLARE_ACCOUNT_ID or D1_DATABASE_ID environment variables");
    }
    cachedDb = createD1RestDatabase({
      accountId,
      databaseId,
      apiToken: e.CLOUDFLARE_API_TOKEN,
      email: e.CLOUDFLARE_EMAIL,
      apiKey: e.CLOUDFLARE_API_KEY
    });
  }
  return {
    DB: cachedDb,
    GITHUB_OWNER: (e.GITHUB_OWNER || "bankbunk").trim(),
    GITHUB_REPO: (e.GITHUB_REPO || "squashvid").trim(),
    GITHUB_BRANCH: (e.GITHUB_BRANCH || "main").trim(),
    APP_NAME: (e.APP_NAME || "Squash").trim(),
    GITHUB_TOKEN: (e.GITHUB_TOKEN || "").trim(),
    BUNKR_TOKEN: (e.BUNKR_TOKEN || "").trim(),
    GOFILE_TOKEN: (e.GOFILE_TOKEN || "").trim() || void 0,
    TG_BOT_TOKEN: (e.TG_BOT_TOKEN || "").trim() || void 0,
    TG_OWNER_ID: (e.TG_OWNER_ID || "").trim() || void 0,
    TG_WEBHOOK_SECRET: (e.TG_WEBHOOK_SECRET || "").trim() || void 0,
    APP_BASE_URL: (e.APP_BASE_URL || "").trim() || void 0,
    PAYLOAD_SECRET: (e.PAYLOAD_SECRET || "").trim(),
    WEBHOOK_SECRET: (e.WEBHOOK_SECRET || "").trim(),
    SESSION_SECRET: (e.SESSION_SECRET || "").trim(),
    APP_PASSWORD_HASH: (e.APP_PASSWORD_HASH || "").trim()
  };
}
function normalizeRewrittenRequest(request) {
  const url = new URL(request.url);
  const routeParam = url.searchParams.get("__route");
  if (routeParam === null) return request;
  url.searchParams.delete("__route");
  if (url.pathname === "/api/index" || url.pathname === "/api/index.mjs" || url.pathname === "/api") {
    const clean = routeParam.replace(/^\/+/, "");
    url.pathname = `/api/${clean}`;
  }
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const init = {
    method: request.method,
    headers: request.headers
  };
  if (hasBody && request.body) {
    init.body = request.body;
    init.duplex = "half";
  }
  return new Request(url.toString(), init);
}
var vercel_entry_default = {
  async fetch(request) {
    const bgTasks = [];
    let env;
    try {
      env = getEnv2();
    } catch (err) {
      return new Response(
        JSON.stringify({ ok: false, error: err instanceof Error ? err.message : "Server misconfigured" }),
        { status: 500, headers: { "Content-Type": "application/json; charset=utf-8" } }
      );
    }
    const req = normalizeRewrittenRequest(request);
    const useNativeWaitUntil = hasVercelRuntimeWaitUntil();
    const ctx = {
      request: req,
      env,
      params: {},
      data: {},
      functionPath: new URL(req.url).pathname,
      waitUntil(promise) {
        const safe = promise.catch(() => {
        });
        if (useNativeWaitUntil) {
          (0, import_functions.waitUntil)(safe);
        } else {
          bgTasks.push(safe);
        }
      },
      passThroughOnException() {
      },
      next: async () => new Response("Not Found", { status: 404 })
    };
    const response = await onRequest(ctx);
    if (!useNativeWaitUntil && bgTasks.length > 0) {
      await Promise.race([
        Promise.allSettled(bgTasks),
        new Promise((r) => setTimeout(r, 12e3))
      ]);
    }
    return response;
  }
};
export {
  vercel_entry_default as default,
  maxDuration
};
