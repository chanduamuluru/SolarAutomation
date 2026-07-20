#pragma once

#include <WiFiUdp.h>
#include <NTPClient.h>

// Simple wrapper around NTPClient to provide epoch milliseconds
class TimeSync {
public:
    // Initialise NTP client (call once after Wi‑Fi is connected)
    static void begin() {
        if (!_started) {
            _udp.begin(_localPort);
            _ntp.begin();
            // Use a public NTP pool server (you can change if needed)
            _ntp.setPoolServerName("pool.ntp.org");
            _ntp.setUpdateInterval(60000); // 1 min
            _ntp.update();
            _started = true;
        }
    }

    // Return current epoch time in milliseconds (UTC)
    static uint64_t getEpochMillis() {
        if (!_started) {
            begin();
        }
        // Force an update if the last one is older than half the update interval
        if (millis() - _lastUpdate > 30000) {
            _ntp.update();
            _lastUpdate = millis();
        }
        return (uint64_t)_ntp.getEpochTime() * 1000ULL;
    }

private:
    inline static WiFiUDP _udp;
    inline static NTPClient _ntp{_udp};
    inline static bool _started = false;
    inline static unsigned long _lastUpdate = 0;
    static const int _localPort = 2390; // arbitrary local port for UDP
};
