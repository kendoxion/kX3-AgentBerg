#include <jni.h>
#include "llama.h"
#include "ggml-backend.h"
#include "chat.h"
#include "sampling.h"
#include <nlohmann/json.hpp>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <climits>
#include <cstdio>
#include <cstring>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string>
#include <sys/stat.h>
#include <vector>

#ifdef __ANDROID__
#include <android/log.h>
#endif

using json = nlohmann::ordered_json;

namespace {

struct LocalRequest {
    std::atomic<bool> cancelled{false};
};

std::mutex model_mutex;
std::unique_ptr<llama_model, decltype(&llama_model_free)> cached_model(nullptr, llama_model_free);
std::unique_ptr<llama_context, decltype(&llama_free)> cached_context(nullptr, llama_free);
std::vector<llama_token> cached_tokens;
std::string cached_session;
std::string cached_path;
bool cached_gpu = false;
int cached_context_size = 0;
int cached_threads = 0;
int cached_prompt_threads = 0;
ino_t cached_inode = 0;
off_t cached_size = 0;
timespec cached_mtime{};

void clear_cached() {
    cached_context.reset();
    cached_tokens.clear();
    cached_session.clear();
    cached_model.reset();
    cached_path.clear();
    cached_gpu = false;
}

std::string jbytes_to_string(JNIEnv * env, jbyteArray data) {
    if (!data) return {};
    const auto len = env->GetArrayLength(data);
    std::string out(len, '\0');
    if (len > 0) {
        env->GetByteArrayRegion(data, 0, len, reinterpret_cast<jbyte *>(out.data()));
    }
    return out;
}

bool aborted(void * p) {
    return p != nullptr && static_cast<LocalRequest *>(p)->cancelled.load();
}

bool progress_cb(float, void * p) {
    return !aborted(p);
}

void initialize_backend() {
    static std::once_flag once;
    std::call_once(once, [] {
#ifdef __ANDROID__
        llama_log_set([](ggml_log_level level, const char * text, void *) {
            if (!text) return;
            if (level == GGML_LOG_LEVEL_ERROR || level == GGML_LOG_LEVEL_WARN ||
                std::strstr(text, "Vulkan") || std::strstr(text, "offload") || std::strstr(text, "KleidiAI")) {
                __android_log_write(ANDROID_LOG_INFO, "Kx3LocalLLM", text);
            }
        }, nullptr);
#endif
        llama_backend_init();
    });
}

ggml_backend_dev_t find_gpu_device() {
    for (size_t i = 0; i < ggml_backend_dev_count(); ++i) {
        auto dev = ggml_backend_dev_get(i);
        const auto type = ggml_backend_dev_type(dev);
        if (type == GGML_BACKEND_DEVICE_TYPE_GPU || type == GGML_BACKEND_DEVICE_TYPE_IGPU) {
            return dev;
        }
    }
    return nullptr;
}

bool load_model_locked(const std::string & path, bool request_gpu, LocalRequest * req) {
    if (aborted(req)) throw std::runtime_error("Local generation cancelled.");
    struct stat info{};
    if (stat(path.c_str(), &info) != 0) {
        throw std::runtime_error("Local model file is missing or unreadable.");
    }

    auto gpu_dev = request_gpu ? find_gpu_device() : nullptr;
    bool use_gpu = (gpu_dev != nullptr);

    const bool same = cached_model &&
        cached_path == path &&
        cached_gpu == use_gpu &&
        cached_inode == info.st_ino &&
        cached_size == info.st_size &&
        cached_mtime.tv_sec == info.st_mtim.tv_sec &&
        cached_mtime.tv_nsec == info.st_mtim.tv_nsec;

    if (same) return cached_gpu;

    clear_cached();

    auto try_load = [&](bool gpu) -> llama_model * {
        auto mp = llama_model_default_params();
        ggml_backend_dev_t devices[2] = {nullptr, nullptr};
        if (gpu && gpu_dev != nullptr) {
            devices[0] = gpu_dev;
            mp.devices = devices;
            mp.n_gpu_layers = 999;
        } else {
            mp.devices = devices;
            mp.n_gpu_layers = 0;
        }
        mp.load_mode = LLAMA_LOAD_MODE_MMAP;
        mp.progress_callback = progress_cb;
        mp.progress_callback_user_data = req;
        return llama_model_load_from_file(path.c_str(), mp);
    };

    llama_model * loaded = try_load(use_gpu);
    if (!loaded && use_gpu && !aborted(req)) {
        // Automatic fallback from Vulkan GPU to ARM64 KleidiAI CPU if GPU driver rejects allocation.
        use_gpu = false;
        loaded = try_load(false);
    }

    if (aborted(req)) {
        if (loaded) llama_model_free(loaded);
        clear_cached();
        throw std::runtime_error("Local generation cancelled.");
    }
    if (!loaded) {
        throw std::runtime_error("Could not load GGUF model. Architecture may be unsupported or RAM is insufficient.");
    }

    cached_model.reset(loaded);
    cached_path = path;
    cached_gpu = use_gpu;
    cached_inode = info.st_ino;
    cached_size = info.st_size;
    cached_mtime = info.st_mtim;
    return use_gpu;
}

bool complete_utf8(const std::string & s) {
    if (s.empty()) return true;
    size_t start = s.size() - 1;
    while (start > 0 && (static_cast<uint8_t>(s[start]) & 0xC0) == 0x80) --start;
    const uint8_t c = static_cast<uint8_t>(s[start]);
    const size_t need = c < 0x80 ? 1 : c < 0xE0 ? 2 : c < 0xF0 ? 3 : 4;
    return (s.size() - start) >= need;
}

void throw_java(JNIEnv * env, const char * message) {
    if (!env->ExceptionCheck()) {
        env->ThrowNew(env->FindClass("java/lang/IllegalStateException"), message ? message : "Native LLM error");
    }
}

} // namespace

extern "C" JNIEXPORT jlong JNICALL
Java_com_kendoxion_kx3ag_local_LocalLlamaNative_nativeCreateRequest(JNIEnv *, jobject) {
    return reinterpret_cast<jlong>(new LocalRequest());
}

extern "C" JNIEXPORT void JNICALL
Java_com_kendoxion_kx3ag_local_LocalLlamaNative_nativeCancelRequest(JNIEnv *, jobject, jlong handle) {
    if (handle != 0) {
        reinterpret_cast<LocalRequest *>(handle)->cancelled.store(true);
    }
}

extern "C" JNIEXPORT void JNICALL
Java_com_kendoxion_kx3ag_local_LocalLlamaNative_nativeDestroyRequest(JNIEnv *, jobject, jlong handle) {
    if (handle != 0) {
        delete reinterpret_cast<LocalRequest *>(handle);
    }
}

extern "C" JNIEXPORT jboolean JNICALL
Java_com_kendoxion_kx3ag_local_LocalLlamaNative_nativeLoadBackend(JNIEnv * env, jobject, jstring path) {
    if (!path) return JNI_FALSE;
    const char * raw = env->GetStringUTFChars(path, nullptr);
    if (!raw) return JNI_FALSE;
    auto reg = ggml_backend_load(raw);
    env->ReleaseStringUTFChars(path, raw);
    return reg != nullptr ? JNI_TRUE : JNI_FALSE;
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_kendoxion_kx3ag_local_LocalLlamaNative_nativeGpuDevice(JNIEnv * env, jobject) {
    try {
        initialize_backend();
        auto dev = find_gpu_device();
        if (dev != nullptr) {
            const char * desc = ggml_backend_dev_description(dev);
            return env->NewStringUTF(desc ? desc : "Vulkan GPU");
        }
    } catch (const std::exception &) {
    }
    return env->NewStringUTF("");
}

extern "C" JNIEXPORT void JNICALL
Java_com_kendoxion_kx3ag_local_LocalLlamaNative_nativeLoadModel(
    JNIEnv * env, jobject, jlong handle, jbyteArray path, jboolean useGpu) {
    try {
        std::lock_guard<std::mutex> lock(model_mutex);
        initialize_backend();
        load_model_locked(jbytes_to_string(env, path), useGpu == JNI_TRUE, reinterpret_cast<LocalRequest *>(handle));
    } catch (const std::exception & e) {
        throw_java(env, e.what());
    }
}

extern "C" JNIEXPORT void JNICALL
Java_com_kendoxion_kx3ag_local_LocalLlamaNative_nativeUnloadModel(JNIEnv *, jobject) {
    std::lock_guard<std::mutex> lock(model_mutex);
    clear_cached();
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_kendoxion_kx3ag_local_LocalLlamaNative_nativeCachedModelPath(JNIEnv * env, jobject) {
    std::lock_guard<std::mutex> lock(model_mutex);
    return env->NewStringUTF(cached_path.c_str());
}

extern "C" JNIEXPORT jbyteArray JNICALL
Java_com_kendoxion_kx3ag_local_LocalLlamaNative_nativeGenerateChat(
    JNIEnv * env,
    jobject,
    jlong handle,
    jbyteArray pathBytes,
    jbyteArray requestBytes,
    jint requestedContext,
    jint maxOutputTokens,
    jint threads,
    jint promptThreads,
    jboolean requestGpu,
    jbyteArray sessionKeyBytes,
    jobject callback) {
    try {
        std::lock_guard<std::mutex> lock(model_mutex);
        auto * request = reinterpret_cast<LocalRequest *>(handle);
        initialize_backend();

        auto cbClass = env->GetObjectClass(callback);
        auto onEventMethod = env->GetMethodID(cbClass, "onEvent", "([B)Z");
        if (!onEventMethod) return nullptr;

        auto emit_json = [&](const json & payload) {
            if (aborted(request)) throw std::runtime_error("Local generation cancelled.");
            const auto serialized = payload.dump(-1, ' ', false, json::error_handler_t::replace);
            auto arr = env->NewByteArray(static_cast<jsize>(serialized.size()));
            env->SetByteArrayRegion(arr, 0, static_cast<jsize>(serialized.size()), reinterpret_cast<const jbyte *>(serialized.data()));
            const bool keep = env->CallBooleanMethod(callback, onEventMethod, arr) == JNI_TRUE;
            env->DeleteLocalRef(arr);
            if (env->ExceptionCheck() || !keep) throw std::runtime_error("Local generation cancelled.");
        };

        if (requestedContext < 256 || maxOutputTokens < 1 || threads < 1 || promptThreads < 1) {
            throw std::runtime_error("Invalid local context, token budget, or thread settings.");
        }

        emit_json({{"status", requestGpu == JNI_TRUE ? "Loading GGUF (Vulkan GPU / CPU)..." : "Loading GGUF (KleidiAI CPU)..."}});
        const bool gpuActive = load_model_locked(jbytes_to_string(env, pathBytes), requestGpu == JNI_TRUE, request);
        auto & model = cached_model;

        const auto raw = json::parse(jbytes_to_string(env, requestBytes));
        common_chat_templates_inputs inputs;
        inputs.messages = common_chat_msgs_parse_oaicompat(common_json::parse(raw.at("messages").dump()));
        if (raw.contains("tools") && raw.at("tools").is_array() && !raw.at("tools").empty()) {
            inputs.tools = common_chat_tools_parse_oaicompat(common_json::parse(raw.at("tools").dump()));
        }
        inputs.enable_thinking = raw.value("enable_thinking", true);
        inputs.reasoning_format = COMMON_REASONING_FORMAT_AUTO;
        inputs.parallel_tool_calls = false;

        auto tmpls = common_chat_templates_init(model.get(), "");
        auto chat = common_chat_templates_apply(tmpls.get(), inputs);
        common_chat_parser_params parser(chat);
        parser.parser = chat.parser;

        const auto * vocab = llama_model_get_vocab(model.get());
        parser.generation_prompt = common_chat_input_tokenize(vocab, chat.generation_prompt);

        const auto prompt = chat.prompt.str();
        int count = -llama_tokenize(vocab, prompt.data(), static_cast<int>(prompt.size()), nullptr, 0, true, true);
        if (count <= 0) throw std::runtime_error("Could not tokenize local chat prompt.");

        std::vector<llama_token> tokens(count);
        if (llama_tokenize(vocab, prompt.data(), static_cast<int>(prompt.size()), tokens.data(), count, true, true) != count) {
            throw std::runtime_error("Could not tokenize local chat prompt.");
        }

        const int64_t required = static_cast<int64_t>(count) + maxOutputTokens;
        if (required >= INT_MAX) throw std::runtime_error("Conversation exceeds addressable token range.");
        const int trainCtx = llama_model_n_ctx_train(model.get());
        int contextSize = static_cast<int>(std::max<int64_t>(requestedContext, required));
        if (trainCtx > 0 && contextSize > trainCtx) {
            contextSize = std::max(count + 128, std::min(contextSize, trainCtx));
        }

        auto cp = llama_context_default_params();
        cp.n_ctx = contextSize;
        cp.offload_kqv = gpuActive;
        cp.op_offload = gpuActive;
        cp.n_batch = 256;
        cp.n_ubatch = 128;
        cp.n_threads = threads;
        cp.n_threads_batch = promptThreads;
        cp.abort_callback = aborted;
        cp.abort_callback_data = request;

        const auto session = jbytes_to_string(env, sessionKeyBytes);
        const bool canCache = !session.empty();
        const bool reusable = canCache && cached_context &&
            cached_session == session &&
            cached_context_size == contextSize &&
            cached_threads == threads &&
            cached_prompt_threads == promptThreads;

        std::unique_ptr<llama_context, decltype(&llama_free)> ctx(nullptr, llama_free);
        if (reusable) {
            ctx = std::move(cached_context);
        } else {
            cached_context.reset();
            cached_tokens.clear();
            cached_session.clear();
            ctx.reset(llama_init_from_model(model.get(), cp));
        }
        if (!ctx) {
            throw std::runtime_error("Not enough RAM to allocate context window. Lower context size in Local AI settings.");
        }

        llama_set_abort_callback(ctx.get(), aborted, request);

        size_t reused = 0;
        if (reusable) {
            const auto commonLen = std::min(cached_tokens.size(), tokens.size());
            while (reused < commonLen && cached_tokens[reused] == tokens[reused]) ++reused;
            if (reused == tokens.size() && reused > 0) --reused;
            if (!llama_memory_seq_rm(llama_get_memory(ctx.get()), 0, static_cast<llama_pos>(reused), -1)) {
                llama_memory_clear(llama_get_memory(ctx.get()), true);
                reused = 0;
            }
        }
        cached_tokens.clear();
        cached_session.clear();

        emit_json({{"status", "Processing prompt..."}});
        const auto startPrompt = std::chrono::steady_clock::now();
        for (int offset = static_cast<int>(reused); offset < count; offset += 256) {
            if (aborted(request)) throw std::runtime_error("Local generation cancelled.");
            auto batch = llama_batch_get_one(tokens.data() + offset, std::min(256, count - offset));
            if (llama_decode(ctx.get(), batch) != 0) {
                throw std::runtime_error("Prompt evaluation failed or was cancelled.");
            }
        }
        const auto endPrompt = std::chrono::steady_clock::now();

        common_params_sampling sp;
        sp.temp = raw.value("temperature", 0.6f);
        sp.top_p = raw.value("top_p", 0.95f);
        sp.grammar.grammar = chat.grammar;
        sp.grammar.type = chat.grammar.empty() ? COMMON_GRAMMAR_TYPE_NONE : COMMON_GRAMMAR_TYPE_TOOL_CALLS;
        sp.grammar_lazy = chat.grammar_lazy;
        sp.grammar_triggers = chat.grammar_triggers;
        for (const auto & tok : chat.preserved_tokens) {
            int id = -1;
            if (llama_tokenize(vocab, tok.data(), static_cast<int>(tok.size()), &id, 1, false, true) == 1) {
                sp.preserved_tokens.insert(id);
            }
        }
        std::unique_ptr<common_sampler, decltype(&common_sampler_free)> sampler(
            common_sampler_init(model.get(), sp), common_sampler_free);
        if (!sampler) throw std::runtime_error("Could not initialize local sampler.");

        common_chat_input output;
        common_chat_msg previous;
        auto publish = [&](bool partial) {
            auto parsed = common_chat_parse(output, partial, parser);
            json ev = json::object();
            if (parsed.content.size() >= previous.content.size() &&
                parsed.content.compare(0, previous.content.size(), previous.content) == 0) {
                const auto delta = parsed.content.substr(previous.content.size());
                if (!delta.empty()) ev["text"] = delta;
            }
            if (parsed.reasoning_content.size() >= previous.reasoning_content.size() &&
                parsed.reasoning_content.compare(0, previous.reasoning_content.size(), previous.reasoning_content) == 0) {
                const auto delta = parsed.reasoning_content.substr(previous.reasoning_content.size());
                if (!delta.empty()) ev["thinking"] = delta;
            }
            if (!ev.empty()) emit_json(ev);
            previous = parsed;
            return parsed;
        };

        emit_json({{"status", gpuActive ? "Generating (Vulkan GPU)" : "Generating (KleidiAI CPU)"}});
        const auto startGen = std::chrono::steady_clock::now();
        int generated = 0;
        bool ended = false;
        llama_pos nPast = count;

        while (generated < maxOutputTokens) {
            if (aborted(request)) throw std::runtime_error("Local generation cancelled.");
            auto token = common_sampler_sample(sampler.get(), ctx.get(), -1);
            common_sampler_accept(sampler.get(), token, true);
            if (llama_vocab_is_eog(vocab, token)) {
                ended = true;
                break;
            }

            std::vector<char> piece(256);
            int length = llama_token_to_piece(vocab, token, piece.data(), static_cast<int>(piece.size()), 0, true);
            if (length < 0) {
                piece.resize(static_cast<size_t>(-length));
                length = llama_token_to_piece(vocab, token, piece.data(), static_cast<int>(piece.size()), 0, true);
            }
            if (length < 0) throw std::runtime_error("Could not decode output token.");

            output.append(std::string(piece.data(), static_cast<size_t>(length)), token);
            ++generated;
            if (complete_utf8(output.text)) {
                publish(true);
            }

            bool hitStop = false;
            for (const auto & marker : chat.additional_stops) {
                if (!marker.empty() && output.text.size() >= marker.size() &&
                    output.text.compare(output.text.size() - marker.size(), marker.size(), marker) == 0) {
                    ended = true;
                    hitStop = true;
                    break;
                }
            }
            if (hitStop || generated >= maxOutputTokens) break;

            auto batch = llama_batch_init(1, 0, 1);
            batch.n_tokens = 1;
            batch.token[0] = token;
            batch.pos[0] = nPast++;
            batch.n_seq_id[0] = 1;
            batch.seq_id[0][0] = 0;
            batch.logits[0] = true;
            const int rc = llama_decode(ctx.get(), batch);
            llama_batch_free(batch);
            if (rc != 0) throw std::runtime_error("Generation failed or was cancelled.");
        }

        const auto endGen = std::chrono::steady_clock::now();
        const double genSeconds = std::chrono::duration<double>(endGen - startGen).count();
        const double promptSeconds = std::chrono::duration<double>(endPrompt - startPrompt).count();
        auto finalParsed = publish(false);

        json calls = json::array();
        if (ended) {
            for (const auto & call : finalParsed.tool_calls) {
                try {
                    auto args = json::parse(call.arguments);
                    if (args.is_object()) {
                        calls.push_back({{"id", call.id}, {"name", call.name}, {"arguments", args}});
                    }
                } catch (...) {
                }
            }
        }

        if (canCache && !aborted(request)) {
            llama_set_abort_callback(ctx.get(), nullptr, nullptr);
            cached_context = std::move(ctx);
            cached_tokens = tokens;
            cached_session = session;
            cached_context_size = contextSize;
            cached_threads = threads;
            cached_prompt_threads = promptThreads;
        }

        const auto summary = json({
            {"input_tokens", count},
            {"output_tokens", generated},
            {"ended", ended},
            {"calls", calls},
            {"backend", gpuActive ? "Vulkan GPU" : "KleidiAI CPU"},
            {"reused_tokens", reused},
            {"prompt_tps", promptSeconds > 0.0 ? (count - reused) / promptSeconds : 0.0},
            {"gen_tps", genSeconds > 0.0 ? generated / genSeconds : 0.0},
        }).dump(-1, ' ', false, json::error_handler_t::replace);

        auto result = env->NewByteArray(static_cast<jsize>(summary.size()));
        env->SetByteArrayRegion(result, 0, static_cast<jsize>(summary.size()), reinterpret_cast<const jbyte *>(summary.data()));
        return result;
    } catch (const std::exception & e) {
        throw_java(env, e.what());
        return nullptr;
    }
}
