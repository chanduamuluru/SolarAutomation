// AlarmMonitor.h — Local alarm limit evaluation engine for ESP32 PTS Gateway
// Evaluates tag values against configured alarm rules with deadband hysteresis.
// Publishes alarm MQTT events when a limit is breached or cleared.

#pragma once
#ifndef ALARM_MONITOR_H
#define ALARM_MONITOR_H

#include <Arduino.h>
#include <ArduinoJson.h>
#include <LittleFS.h>
#include <vector>
#include <map>

// ──────────────────────────────────────────────────────────────────────────────
// Data Structures
// ──────────────────────────────────────────────────────────────────────────────

enum class AlarmSeverity { INFO, WARNING, CRITICAL };

struct AlarmRule {
    String  tagId;
    float   highLimit;     // NaN = not configured
    float   lowLimit;      // NaN = not configured
    float   deadband;      // Hysteresis band
    AlarmSeverity severity;
    bool    enabled;
    bool    notifyMqtt;
    String  customTopic;   // Optional override topic

    AlarmRule()
        : highLimit(NAN), lowLimit(NAN), deadband(0.0f),
          severity(AlarmSeverity::WARNING), enabled(true), notifyMqtt(true) {}
};

enum class AlarmState { NORMAL, HIGH_ALARM, LOW_ALARM };

struct AlarmStatus {
    AlarmState state = AlarmState::NORMAL;
    unsigned long lastTriggerMs = 0;
    float         lastValue     = NAN;
};

// ──────────────────────────────────────────────────────────────────────────────
// AlarmMonitor Class
// ──────────────────────────────────────────────────────────────────────────────

class AlarmMonitor {
public:
    AlarmMonitor() = default;

    // Load alarm rules from /alarms.json in LittleFS
    bool loadRules() {
        const char* path = "/alarms.json";
        if (!LittleFS.exists(path)) {
            Serial.println("⚠️  AlarmMonitor: /alarms.json not found");
            return false;
        }
        File f = LittleFS.open(path, "r");
        if (!f) { Serial.println("❌ AlarmMonitor: Cannot open alarms.json"); return false; }

        JsonDocument doc;
        DeserializationError err = deserializeJson(doc, f);
        f.close();
        if (err) {
            Serial.printf("❌ AlarmMonitor JSON parse error: %s\n", err.c_str());
            return false;
        }

        _rules.clear();
        _states.clear();
        JsonArray arr = doc["rules"].as<JsonArray>();
        for (JsonObject obj : arr) {
            AlarmRule r;
            r.tagId    = obj["tagId"].as<String>();
            r.enabled  = obj["enabled"] | true;
            r.deadband = obj["deadband"] | 0.0f;

            const char* sev = obj["severity"] | "WARNING";
            if (strcmp(sev, "CRITICAL") == 0) r.severity = AlarmSeverity::CRITICAL;
            else if (strcmp(sev, "INFO") == 0) r.severity = AlarmSeverity::INFO;
            else                               r.severity = AlarmSeverity::WARNING;

            if (!obj["highLimit"].isNull()) r.highLimit = obj["highLimit"].as<float>();
            if (!obj["lowLimit"].isNull())  r.lowLimit  = obj["lowLimit"].as<float>();
            if (!obj["customTopic"].isNull()) r.customTopic = obj["customTopic"].as<String>();

            r.notifyMqtt = obj["notifyMqtt"] | true;
            _rules.push_back(r);
            _states[r.tagId] = AlarmStatus{};
        }

        Serial.printf("✅ AlarmMonitor: %d rule(s) loaded\n", (int)_rules.size());
        return true;
    }

    // Save alarm rules (received via MQTT) to LittleFS
    bool saveRules(const String& jsonPayload) {
        File f = LittleFS.open("/alarms.json", "w");
        if (!f) { Serial.println("❌ AlarmMonitor: Cannot write alarms.json"); return false; }
        f.print(jsonPayload);
        f.close();
        Serial.println("✅ AlarmMonitor: Rules saved to /alarms.json");
        return loadRules(); // Reload into memory
    }

    // Evaluate a tag value against all matching alarm rules.
    // Returns a list of alarm events to publish (tagId, severity, message).
    struct AlarmEvent {
        String tagId;
        String severity;
        String message;
        bool   isCleared; // true = return to normal
    };

    std::vector<AlarmEvent> evaluate(const String& tagId, float value) {
        std::vector<AlarmEvent> events;
        for (auto& rule : _rules) {
            if (!rule.enabled || rule.tagId != tagId) continue;

            AlarmStatus& st = _states[tagId];
            AlarmState   prevState = st.state;
            AlarmState   newState  = AlarmState::NORMAL;

            // ── HIGH limit check ──────────────────────────────────────────
            if (!isnan(rule.highLimit)) {
                float triggerHigh = rule.highLimit;
                float clearHigh   = rule.highLimit - rule.deadband;
                if (value >= triggerHigh) {
                    newState = AlarmState::HIGH_ALARM;
                } else if (prevState == AlarmState::HIGH_ALARM && value < clearHigh) {
                    newState = AlarmState::NORMAL;
                } else if (prevState == AlarmState::HIGH_ALARM) {
                    newState = AlarmState::HIGH_ALARM; // Hold in alarm within deadband
                }
            }

            // ── LOW limit check ───────────────────────────────────────────
            if (!isnan(rule.lowLimit) && newState == AlarmState::NORMAL) {
                float triggerLow = rule.lowLimit;
                float clearLow   = rule.lowLimit + rule.deadband;
                if (value <= triggerLow) {
                    newState = AlarmState::LOW_ALARM;
                } else if (prevState == AlarmState::LOW_ALARM && value > clearLow) {
                    newState = AlarmState::NORMAL;
                } else if (prevState == AlarmState::LOW_ALARM) {
                    newState = AlarmState::LOW_ALARM;
                }
            }

            bool triggerRepeat = false;
            if (newState != AlarmState::NORMAL && newState == prevState) {
                if (millis() - st.lastTriggerMs >= 15000) {
                    triggerRepeat = true;
                }
            }

            // ── Generate event if state changed or 15s repetition elapsed ──
            if (newState != prevState || triggerRepeat) {
                AlarmEvent ev;
                ev.tagId     = tagId;
                ev.isCleared = (newState == AlarmState::NORMAL);
                ev.severity  = _severityStr(rule.severity);

                if (!ev.isCleared) {
                    if (newState == AlarmState::HIGH_ALARM) {
                        ev.message = String("HIGH alarm: ") + tagId + " = " + String(value, 2)
                                   + " (limit: " + String(rule.highLimit, 2) + ")";
                    } else {
                        ev.message = String("LOW alarm: ") + tagId + " = " + String(value, 2)
                                   + " (limit: " + String(rule.lowLimit, 2) + ")";
                    }
                } else {
                    ev.message = String("CLEARED: ") + tagId + " returned to normal (" + String(value, 2) + ")";
                    ev.severity = "INFO";
                }

                st.state         = newState;
                st.lastTriggerMs = millis();
                st.lastValue     = value;
                events.push_back(ev);

                Serial.printf("🔔 Alarm [%s] %s: %s\n", ev.severity.c_str(),
                              ev.isCleared ? "CLEARED" : (triggerRepeat ? "REPEATED" : "TRIGGERED"), ev.message.c_str());
            }
        }
        return events;
    }

    // Get the current alarm state for a tag (for health/status reporting)
    AlarmState getState(const String& tagId) const {
        auto it = _states.find(tagId);
        return (it != _states.end()) ? it->second.state : AlarmState::NORMAL;
    }

    int activeAlarmCount() const {
        int count = 0;
        for (auto& kv : _states)
            if (kv.second.state != AlarmState::NORMAL) count++;
        return count;
    }

    const std::vector<AlarmRule>& rules() const { return _rules; }

private:
    std::vector<AlarmRule>        _rules;
    std::map<String, AlarmStatus> _states;

    static String _severityStr(AlarmSeverity s) {
        switch (s) {
            case AlarmSeverity::CRITICAL: return "CRITICAL";
            case AlarmSeverity::INFO:     return "INFO";
            default:                      return "WARNING";
        }
    }
};

#endif // ALARM_MONITOR_H
