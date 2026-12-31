#include "llama.h"

#include <emscripten/emscripten.h>
#include <string>
#include <vector>

namespace {
llama_model * model = nullptr;
llama_context * ctx = nullptr;
llama_sampler * sampler = nullptr;
std::string last;
}

extern "C" {

EMSCRIPTEN_KEEPALIVE int nagamochi_load(const char * path) {
  if (model != nullptr) {
    return 0;
  }
  llama_log_set([](ggml_log_level, const char *, void *) {}, nullptr);
  llama_backend_init();
  llama_model_params model_params = llama_model_default_params();
  model_params.n_gpu_layers = 0;
  model = llama_model_load_from_file(path, model_params);
  if (model == nullptr) {
    return 1;
  }
  llama_context_params ctx_params = llama_context_default_params();
  ctx_params.n_ctx = 256;
  ctx_params.n_batch = 256;
  ctx = llama_init_from_model(model, ctx_params);
  if (ctx == nullptr) {
    return 2;
  }
  sampler = llama_sampler_chain_init(llama_sampler_chain_default_params());
  llama_sampler_chain_add(sampler, llama_sampler_init_greedy());
  return 0;
}

EMSCRIPTEN_KEEPALIVE const char * nagamochi_convert(const char * prompt) {
  last.clear();
  if (ctx == nullptr || prompt == nullptr) {
    return last.c_str();
  }
  const llama_vocab * vocab = llama_model_get_vocab(model);
  const std::string text = prompt;
  const int n_prompt = -llama_tokenize(vocab, text.c_str(), text.size(), nullptr, 0, true, true);
  if (n_prompt <= 0) {
    return last.c_str();
  }
  std::vector<llama_token> tokens(n_prompt);
  if (llama_tokenize(vocab, text.c_str(), text.size(), tokens.data(), tokens.size(), true, true) < 0) {
    return last.c_str();
  }
  llama_memory_clear(llama_get_memory(ctx), true);
  llama_batch batch = llama_batch_get_one(tokens.data(), static_cast<int32_t>(tokens.size()));
  if (llama_decode(ctx, batch) != 0) {
    return last.c_str();
  }
  for (int i = 0; i < 48; i++) {
    const llama_token token = llama_sampler_sample(sampler, ctx, -1);
    if (llama_vocab_is_eog(vocab, token)) {
      break;
    }
    char buf[128];
    const int n = llama_token_to_piece(vocab, token, buf, sizeof(buf), 0, true);
    if (n < 0) {
      break;
    }
    last.append(buf, n);
    llama_token next = token;
    batch = llama_batch_get_one(&next, 1);
    if (llama_decode(ctx, batch) != 0) {
      break;
    }
  }
  return last.c_str();
}

}
