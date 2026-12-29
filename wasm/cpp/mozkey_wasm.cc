#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <memory>
#include <string>
#include <string_view>
#include <vector>

#include "converter/converter_interface.h"
#include "converter/segments.h"
#include "data_manager/data_manager.h"
#include "dictionary/user_dictionary_storage.h"
#include "engine/engine.h"
#include "protocol/user_dictionary_storage.pb.h"
#include "request/conversion_request.h"

namespace {

std::unique_ptr<mozc::Engine> g_engine;
std::string g_result;
constexpr int kMaxCandidates = 9;

std::string JsonEscape(std::string_view text) {
  std::string out;
  out.push_back('"');
  for (unsigned char c : text) {
    switch (c) {
      case '"':
        out += "\\\"";
        break;
      case '\\':
        out += "\\\\";
        break;
      case '\n':
        out += "\\n";
        break;
      case '\r':
        out += "\\r";
        break;
      case '\t':
        out += "\\t";
        break;
      default:
        if (c < 0x20) {
          const char* hex = "0123456789abcdef";
          out += "\\u00";
          out.push_back(hex[c >> 4]);
          out.push_back(hex[c & 0x0f]);
        } else {
          out.push_back(static_cast<char>(c));
        }
    }
  }
  out.push_back('"');
  return out;
}

bool ConvertReading(std::string_view reading, mozc::Segments* segments) {
  if (g_engine == nullptr || reading.empty()) {
    return false;
  }
  segments->Clear();
  const mozc::ConversionRequest request =
      mozc::ConversionRequestBuilder()
          .SetKey(reading)
          .SetRequestType(mozc::ConversionRequest::CONVERSION)
          .Build();
  return g_engine->GetConverter()->StartConversion(request, segments);
}

std::string SegmentsToJson(const mozc::Segments& segments) {
  std::string json = "{\"segments\":[";
  for (size_t i = 0; i < segments.conversion_segments_size(); ++i) {
    const mozc::Segment& segment = segments.conversion_segment(i);
    if (i > 0) {
      json += ',';
    }
    json += "{\"reading\":";
    json += JsonEscape(segment.key());
    json += ",\"candidates\":[";
    const int count =
        std::min(static_cast<int>(segment.candidates_size()), kMaxCandidates);
    for (int c = 0; c < count; ++c) {
      if (c > 0) {
        json += ',';
      }
      json += JsonEscape(segment.candidate(c).value);
    }
    json += "]}";
  }
  json += "]}";
  return json;
}

std::vector<int> ParseChoices(std::string_view choices) {
  std::vector<int> parsed;
  int current = 0;
  bool in_number = false;
  for (char c : choices) {
    if (c >= '0' && c <= '9') {
      current = current * 10 + (c - '0');
      in_number = true;
    } else if (in_number) {
      parsed.push_back(current);
      current = 0;
      in_number = false;
    }
  }
  if (in_number) {
    parsed.push_back(current);
  }
  return parsed;
}

bool ReloadUserDictionary() {
  return g_engine != nullptr && g_engine->Reload();
}

}  // namespace

extern "C" {

int mozkey_init(const uint8_t* data, int size) {
  if (data == nullptr || size <= 0) {
    return 0;
  }
  const std::string_view bytes(reinterpret_cast<const char*>(data),
                               static_cast<size_t>(size));
  auto data_manager = mozc::DataManager::CreateFromArray(bytes);
  if (!data_manager.ok()) {
    return 0;
  }
  auto engine = mozc::Engine::CreateEngine(std::move(*data_manager));
  if (!engine.ok()) {
    return 0;
  }
  g_engine = std::move(*engine);
  g_engine->ReloadAndWait();
  return 1;
}

const char* mozkey_convert(const char* reading) {
  g_result = "{\"segments\":[]}";
  if (reading == nullptr) {
    return g_result.c_str();
  }
  mozc::Segments segments;
  if (!ConvertReading(reading, &segments)) {
    return g_result.c_str();
  }
  g_result = SegmentsToJson(segments);
  return g_result.c_str();
}

int mozkey_commit(const char* reading, const char* choices) {
  if (reading == nullptr || choices == nullptr) {
    return 0;
  }
  mozc::Segments segments;
  if (!ConvertReading(reading, &segments)) {
    return 0;
  }
  const std::vector<int> parsed = ParseChoices(choices);
  if (parsed.size() != segments.conversion_segments_size()) {
    return 0;
  }
  std::vector<size_t> indexes;
  indexes.reserve(parsed.size());
  for (size_t i = 0; i < parsed.size(); ++i) {
    const int candidate = parsed[i];
    if (candidate < 0 ||
        candidate >= static_cast<int>(segments.conversion_segment(i).candidates_size())) {
      return 0;
    }
    indexes.push_back(static_cast<size_t>(candidate));
  }
  const mozc::ConversionRequest request =
      mozc::ConversionRequestBuilder()
          .SetKey(reading)
          .SetRequestType(mozc::ConversionRequest::CONVERSION)
          .Build();
  for (size_t i = 0; i < indexes.size(); ++i) {
    if (!g_engine->GetConverter()->CommitSegmentValue(
            &segments, i, static_cast<int>(indexes[i]))) {
      return 0;
    }
  }
  g_engine->GetConverter()->FinishConversion(request, &segments);
  g_engine->Sync();
  return 1;
}

const char* mozkey_export_profile() {
  g_result = "{";
  const char* names[] = {"segment.db", "boundary.db", "user_dictionary.db"};
  bool first = true;
  for (const char* name : names) {
    const std::string path = std::string("/tmp/") + name;
    FILE* file = fopen(path.c_str(), "rb");
    if (file == nullptr) {
      continue;
    }
    std::string bytes;
    char buffer[4096];
    while (true) {
      const size_t n = fread(buffer, 1, sizeof(buffer), file);
      if (n == 0) {
        break;
      }
      bytes.append(buffer, n);
    }
    fclose(file);
    if (!first) {
      g_result += ',';
    }
    first = false;
    g_result += JsonEscape(name);
    g_result += ':';
    g_result += JsonEscape(bytes);
  }
  g_result += '}';
  return g_result.c_str();
}

int mozkey_import_profile_file(const char* name, const uint8_t* data, int size) {
  if (name == nullptr || data == nullptr || size < 0) {
    return 0;
  }
  const std::string path = std::string("/tmp/") + name;
  FILE* file = fopen(path.c_str(), "wb");
  if (file == nullptr) {
    return 0;
  }
  const size_t written =
      fwrite(data, 1, static_cast<size_t>(size), file);
  fclose(file);
  return written == static_cast<size_t>(size) ? 1 : 0;
}

int mozkey_reload() { return ReloadUserDictionary() ? 1 : 0; }

int mozkey_user_dict_replace(const char* json) {
  if (json == nullptr || g_engine == nullptr) {
    return 0;
  }
  mozc::UserDictionaryStorage storage;
  storage.Load();
  storage.Lock();
  auto& proto = storage.GetProto();
  proto.clear_dictionaries();
  auto* dictionary = proto.add_dictionaries();
  dictionary->set_id(1);
  dictionary->set_name("mozkey");
  std::string_view text(json);
  size_t pos = 0;
  while (pos < text.size()) {
    const size_t tab = text.find('\t', pos);
    const size_t nl = text.find('\n', pos);
    if (tab == std::string_view::npos || nl == std::string_view::npos || tab > nl) {
      break;
    }
    auto* entry = dictionary->add_entries();
    entry->set_key(std::string(text.substr(pos, tab - pos)));
    entry->set_value(std::string(text.substr(tab + 1, nl - tab - 1)));
    entry->set_pos(mozc::user_dictionary::UserDictionary::NOUN);
    pos = nl + 1;
  }
  const bool saved = storage.Save().ok();
  storage.UnLock();
  if (!saved) {
    return 0;
  }
  return ReloadUserDictionary() ? 1 : 0;
}

}  // extern "C"
