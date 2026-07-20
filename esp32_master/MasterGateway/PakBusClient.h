// esp32_master/MasterGateway/PakBusClient.h
#pragma once

#include <Arduino.h>
#include <vector>
#include <unordered_map>
#include <cmath>

class PakBusClient {
public:
    enum : uint8_t {
        SYNC_BYTE = 0xBD,

        LINK_RING     = 0x09,
        LINK_READY    = 0x0A,
        LINK_FINISHED = 0x0B,

        PROTO_PAKCTRL = 0x00,
        PROTO_BMP5    = 0x01,

        // PakCtrl
        MSG_HELLO_CMD  = 0x09,
        MSG_HELLO_RESP = 0x89,
        MSG_BYE        = 0x0D,

        // BMP5
        MSG_CLOCK_CMD        = 0x17,
        MSG_CLOCK_RESP       = 0x97,
        MSG_COLLECT_CMD      = 0x09,
        MSG_COLLECT_RESP     = 0x89,
        MSG_GETTABLEDEF_CMD  = 0x0B,
        MSG_GETTABLEDEF_RESP = 0x8B,
        MSG_GETPROGSTAT_CMD  = 0x18,
        MSG_GETPROGSTAT_RESP = 0x98,
        MSG_PLEASE_WAIT      = 0xA1,

        MODE_NEWEST_N_RECORDS = 0x05
    };

    enum : uint16_t {
        SRC_NODE = 0x802,
        DEST_NODE_DEFAULT = 0x001
    };

    struct Packet {
        uint8_t linkState;
        uint16_t dstPhyAddr;
        uint8_t expMore;
        uint8_t priority;
        uint16_t srcPhyAddr;
        uint8_t hiProto;
        uint16_t dstNode;
        uint8_t hopCnt;
        uint16_t srcNode;
        uint8_t msgType;
        uint8_t tranNbr;
        std::vector<uint8_t> raw;
    };

    struct RawRecord {
        uint8_t respCode;
        uint16_t tableNbr;
        uint16_t tableDefSig;
        uint32_t recordNbr;
        uint16_t nbrOfRecs;
        uint32_t seconds1990;
        uint32_t nanoseconds;
        std::vector<float> fields;
    };

    // ─── Cache for Table definition signatures ────────────────────────────────
    static std::unordered_map<uint16_t, uint16_t>& getTableSignatures() {
        static std::unordered_map<uint16_t, uint16_t> sigs;
        return sigs;
    }

    // ─── Transaction Numbering ──────────────────────────────────────────────────
    static uint8_t nextTran() {
        static uint8_t tranNbr = 1;
        uint8_t t = tranNbr;
        tranNbr++;
        if (tranNbr == 0) {
            tranNbr = 1;
        }
        return t;
    }

    // ─── Signature Calculation ──────────────────────────────────────────────────
    static uint16_t calculateSignature(const uint8_t* buf, size_t len, uint16_t seed) {
        uint16_t sig = seed;
        for (size_t i = 0; i < len; ++i) {
            uint8_t b = buf[i];
            uint16_t j = sig;
            sig = (sig << 1) & 0x01FF;
            if (sig >= 0x0100) {
                sig++;
            }
            sig = (((uint16_t(b) + sig + (j >> 8)) & 0xFF) | (j << 8)) & 0xFFFF;
        }
        return sig;
    }

    static void calculateSignatureNullifier(uint16_t sig, uint8_t nul[2]) {
        uint8_t b0 = 0;
        for (int i = 0; i < 256; i++) {
            uint8_t b0_buf[1] = {b0};
            uint16_t s = calculateSignature(b0_buf, 1, sig);
            uint8_t b1 = 0;
            bool found = false;
            for (int j = 0; j < 256; j++) {
                uint8_t b1_buf[1] = {b1};
                if (calculateSignature(b1_buf, 1, s) == 0) {
                    found = true;
                    break;
                }
                b1++;
            }
            if (found) {
                nul[0] = b0;
                nul[1] = b1;
                return;
            }
            b0++;
        }
        nul[0] = 0;
        nul[1] = 0;
    }

    // ─── Quoting/Unquoting ──────────────────────────────────────────────────────
    static void quote(const std::vector<uint8_t>& body, std::vector<uint8_t>& out) {
        out.clear();
        out.push_back(SYNC_BYTE);
        for (uint8_t b : body) {
            if (b == 0xBD) {
                out.push_back(0xBC);
                out.push_back(0xBD);
            } else if (b == 0xBC) {
                out.push_back(0xBC);
                out.push_back(0xBC);
            } else {
                out.push_back(b);
            }
        }
        out.push_back(SYNC_BYTE);
    }

    static std::vector<uint8_t> unquote(const std::vector<uint8_t>& raw) {
        size_t start = 0;
        while (start < raw.size() && raw[start] == SYNC_BYTE) {
            start++;
        }
        size_t end = raw.size();
        while (end > start && raw[end - 1] == SYNC_BYTE) {
            end--;
        }
        
        std::vector<uint8_t> out;
        bool esc = false;
        for (size_t i = start; i < end; ++i) {
            uint8_t b = raw[i];
            if (esc) {
                out.push_back(b);
                esc = false;
            } else if (b == 0xBC) {
                esc = true;
            } else {
                out.push_back(b);
            }
        }
        return out;
    }

    // ─── Packet Builders ────────────────────────────────────────────────────────
    static std::vector<uint8_t> buildPacket(uint8_t linkState, uint8_t hiProto, uint8_t expMore, 
                                            const std::vector<uint8_t>& msgBytes, uint16_t destNode) {
        std::vector<uint8_t> body(8);
        uint16_t w0 = (uint16_t(linkState) << 12) | (destNode & 0x0FFF);
        uint16_t w1 = (uint16_t(expMore) << 14) | (uint16_t(1) << 12) | (SRC_NODE & 0x0FFF);
        uint16_t w2 = (uint16_t(hiProto) << 12) | (destNode & 0x0FFF);
        uint16_t w3 = (uint16_t(0) << 12) | (SRC_NODE & 0x0FFF);

        body[0] = w0 >> 8; body[1] = w0 & 0xFF;
        body[2] = w1 >> 8; body[3] = w1 & 0xFF;
        body[4] = w2 >> 8; body[5] = w2 & 0xFF;
        body[6] = w3 >> 8; body[7] = w3 & 0xFF;

        body.insert(body.end(), msgBytes.begin(), msgBytes.end());

        uint16_t sig = calculateSignature(body.data(), body.size(), 0xAAAA);
        uint8_t nul[2];
        calculateSignatureNullifier(sig, nul);
        body.push_back(nul[0]);
        body.push_back(nul[1]);

        std::vector<uint8_t> pkt;
        quote(body, pkt);
        return pkt;
    }

    static std::vector<uint8_t> helloPacket(uint16_t destNode) {
        uint8_t tran = nextTran();
        std::vector<uint8_t> msg = {MSG_HELLO_CMD, tran, 0x00, 0x02, 0x07, 0x08};
        return buildPacket(LINK_RING, PROTO_PAKCTRL, 0x01, msg, destNode);
    }

    static std::vector<uint8_t> helloResponse(uint8_t tran, uint16_t destNode) {
        std::vector<uint8_t> msg = {MSG_HELLO_RESP, tran, 0x00, 0x02, 0x07, 0x08};
        return buildPacket(LINK_READY, PROTO_PAKCTRL, 0x01, msg, destNode);
    }

    static std::vector<uint8_t> byePacket(uint16_t destNode) {
        uint8_t tran = nextTran();
        std::vector<uint8_t> msg = {MSG_BYE, tran};
        return buildPacket(LINK_FINISHED, PROTO_PAKCTRL, 0x00, msg, destNode);
    }

    static std::vector<uint8_t> clockPacket(uint8_t& tranOut, uint16_t destNode) {
        tranOut = nextTran();
        std::vector<uint8_t> msg = {
            MSG_CLOCK_CMD, tranOut,
            0x00, 0x00,
            0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
        };
        return buildPacket(LINK_READY, PROTO_BMP5, 0x01, msg, destNode);
    }

    static std::vector<uint8_t> getTableDefPacket(uint16_t tableNbr, uint8_t& tranOut, uint16_t destNode) {
        tranOut = nextTran();
        std::vector<uint8_t> msg = {
            MSG_GETTABLEDEF_CMD, tranOut,
            0x00, 0x00, // security code
            (uint8_t)(tableNbr >> 8), (uint8_t)(tableNbr & 0xFF)
        };
        return buildPacket(LINK_READY, PROTO_BMP5, 0x01, msg, destNode);
    }

    static std::vector<uint8_t> collectDataPacket(uint16_t tableNbr, uint16_t tableDefSig, uint8_t& tranOut, uint16_t destNode) {
        tranOut = nextTran();
        uint16_t tbl = tableNbr | 0x8000;
        std::vector<uint8_t> msg = {
            MSG_COLLECT_CMD, tranOut,
            0x00, 0x00, // security code
            MODE_NEWEST_N_RECORDS,
            (uint8_t)(tbl >> 8), (uint8_t)(tbl & 0xFF),
            (uint8_t)(tableDefSig >> 8), (uint8_t)(tableDefSig & 0xFF),
            0x00, 0x00, 0x00, 0x01, // P1: newest 1 record
            0x00, 0x00 // field 0 = all fields
        };
        return buildPacket(LINK_READY, PROTO_BMP5, 0x01, msg, destNode);
    }

    // ─── Packet Decoder ─────────────────────────────────────────────────────────
    static bool decodePacket(const std::vector<uint8_t>& data, Packet& p) {
        if (data.size() < 10) return false;
        uint16_t w0 = (uint16_t(data[0]) << 8) | data[1];
        uint16_t w1 = (uint16_t(data[2]) << 8) | data[3];
        uint16_t w2 = (uint16_t(data[4]) << 8) | data[5];
        uint16_t w3 = (uint16_t(data[6]) << 8) | data[7];

        p.linkState  = w0 >> 12;
        p.dstPhyAddr = w0 & 0x0FFF;
        p.expMore    = w1 >> 14;
        p.priority   = (w1 >> 12) & 0x03;
        p.srcPhyAddr = w1 & 0x0FFF;
        p.hiProto    = w2 >> 12;
        p.dstNode    = w2 & 0x0FFF;
        p.hopCnt     = w3 >> 12;
        p.srcNode    = w3 & 0x0FFF;

        p.raw.assign(data.begin() + 8, data.end());
        if (p.raw.size() >= 2) {
            p.msgType = p.raw[0];
            p.tranNbr = p.raw[1];
        } else {
            p.msgType = 0;
            p.tranNbr = 0;
        }
        return true;
    }

    // ─── Serial RS-485 DE/RE Helpers ───────────────────────────────────────────
    static void setRS485TX() {
        digitalWrite(4, HIGH); // Pin 4 is RS485_DE_RE
        delayMicroseconds(50);
    }

    static void setRS485RX(Stream* s) {
        s->flush(); // wait for transmit buffer to empty
        delayMicroseconds(1200);
        digitalWrite(4, LOW); // DE_RE low for RX
    }

    // ─── I/O Methods ────────────────────────────────────────────────────────────
    static void writePacket(Stream* s, const std::vector<uint8_t>& pkt, bool isSerial) {
        if (isSerial) {
            setRS485TX();
            uint8_t wake[6] = {SYNC_BYTE, SYNC_BYTE, SYNC_BYTE, SYNC_BYTE, SYNC_BYTE, SYNC_BYTE};
            s->write(wake, 6);
            s->write(pkt.data(), pkt.size());
            setRS485RX(s);
        } else {
            s->write(pkt.data(), pkt.size());
        }
    }

    static void sendWake(Stream* s, bool isSerial) {
        if (!isSerial) return;
        setRS485TX();
        uint8_t wake[40];
        memset(wake, SYNC_BYTE, 40);
        s->write(wake, 40);
        setRS485RX(s);
        delay(600);
    }

    static bool readPacket(Stream* s, uint32_t timeoutMs, std::vector<uint8_t>& outPacket) {
        unsigned long start = millis();
        std::vector<uint8_t> buf;
        bool inPacket = false;
        bool prevWasBD = false;

        while (true) {
            if (millis() - start > timeoutMs) {
                return false; // Timeout
            }
            if (s->available() > 0) {
                uint8_t b = s->read();
                if (b == SYNC_BYTE) {
                    if (!inPacket) {
                        inPacket = true;
                        buf.clear();
                        buf.push_back(b);
                        prevWasBD = true;
                    } else if (prevWasBD) {
                        buf.clear();
                        buf.push_back(b);
                    } else {
                        buf.push_back(b);
                        std::vector<uint8_t> unq = unquote(buf);
                        if (unq.size() < 10) {
                            buf.clear();
                            buf.push_back(b);
                            prevWasBD = true;
                            continue;
                        }
                        if (calculateSignature(unq.data(), unq.size(), 0xAAAA) != 0) {
                            buf.clear();
                            buf.push_back(b);
                            prevWasBD = true;
                            continue;
                        }
                        outPacket.assign(unq.begin(), unq.end() - 2);
                        return true;
                    }
                } else {
                    prevWasBD = false;
                    if (inPacket) {
                        buf.push_back(b);
                    }
                }
            } else {
                delay(1);
            }
        }
    }

    // ─── Floating Point Decoding ────────────────────────────────────────────────
    static float decodeFP2(const uint8_t* b) {
        uint16_t v = (uint16_t(b[0]) << 8) | b[1];
        int exp = (v >> 12) & 0x07;
        uint16_t mant = v & 0x0FFF;
        bool neg = (v & 0x8000) != 0;
        float val = (float)mant * pow(10, exp - 6);
        if (neg) {
            val = -val;
        }
        return val;
    }

    static float decodeFP4(const uint8_t* b) {
        uint32_t val32 = (uint32_t(b[0]) << 24) | (uint32_t(b[1]) << 16) | (uint32_t(b[2]) << 8) | b[3];
        union {
            uint32_t u32;
            float f32;
        } converter;
        converter.u32 = val32;
        return converter.f32;
    }

    static void decodeFields(const uint8_t* data, size_t len, std::vector<float>& fields) {
        fields.clear();
        for (size_t i = 0; i + 4 <= len; i += 4) {
            float v = decodeFP4(data + i);
            if (std::isnan(v) || std::isinf(v) || (v == 0.0f && data[i] == 0 && data[i + 1] == 0)) {
                fields.push_back(decodeFP2(data + i));
                fields.push_back(decodeFP2(data + i + 2));
            } else {
                fields.push_back(v);
            }
        }
    }

    static uint64_t campbellSecsToUnixMillis(uint32_t seconds1990, uint32_t nanoseconds) {
        uint64_t unixSecs = (uint64_t)seconds1990 + 631152000ULL;
        return (unixSecs * 1000ULL) + (nanoseconds / 1000000ULL);
    }

    // ─── Protocol Transactions ──────────────────────────────────────────────────
    static bool doHello(Stream* s, bool isSerial, uint16_t destNode) {
        Serial.printf("🤖 PakBus doHello starting to node %d (serial: %d)...\n", destNode, isSerial);
        std::vector<uint8_t> pkt = helloPacket(destNode);
        for (int attempt = 1; attempt <= 3; attempt++) {
            writePacket(s, pkt, isSerial);
            std::vector<uint8_t> raw;
            if (!readPacket(s, 4000, raw)) {
                Serial.printf("  hello attempt %d: read timeout\n", attempt);
                sendWake(s, isSerial);
                continue;
            }
            Packet p;
            if (!decodePacket(raw, p)) {
                continue;
            }
            if (p.msgType == MSG_HELLO_RESP) {
                Serial.printf("← Hello response from node %d ✓\n", p.srcNode);
                std::vector<uint8_t> resp = helloResponse(p.tranNbr, destNode);
                writePacket(s, resp, isSerial);
                return true;
            }
            if (p.msgType == MSG_HELLO_CMD) {
                Serial.printf("← Logger initiated hello (node %d)\n", p.srcNode);
                std::vector<uint8_t> resp = helloResponse(p.tranNbr, destNode);
                writePacket(s, resp, isSerial);
                std::vector<uint8_t> raw2;
                if (readPacket(s, 4000, raw2)) {
                    Packet p2;
                    if (decodePacket(raw2, p2) && p2.msgType == MSG_HELLO_RESP) {
                        return true;
                    }
                }
            }
        }
        return false;
    }

    static bool probeTableDef(Stream* s, bool isSerial, uint16_t tableNbr, uint16_t destNode, uint16_t& outDefSig) {
        uint8_t tran;
        std::vector<uint8_t> pkt = getTableDefPacket(tableNbr, tran, destNode);
        writePacket(s, pkt, isSerial);

        unsigned long start = millis();
        while (millis() - start < 6000) {
            std::vector<uint8_t> raw;
            if (!readPacket(s, 4000, raw)) {
                return false;
            }
            Packet p;
            if (!decodePacket(raw, p)) continue;
            if (p.msgType == MSG_PLEASE_WAIT) continue;
            if (p.hiProto == PROTO_BMP5 && p.msgType == MSG_GETTABLEDEF_RESP && p.tranNbr == tran) {
                if (p.raw.size() < 3) return false;
                uint8_t respCode = p.raw[2];
                if (respCode != 0) {
                    Serial.printf("GetTableDef[%d] response code error: 0x%02X\n", tableNbr, respCode);
                    return false;
                }
                
                std::vector<uint8_t> payload(p.raw.begin() + 3, p.raw.end());
                if (p.expMore != 0) {
                    unsigned long cStart = millis();
                    while (millis() - cStart < 4000) {
                        std::vector<uint8_t> raw2;
                        if (!readPacket(s, 2000, raw2)) break;
                        Packet p2;
                        if (!decodePacket(raw2, p2)) continue;
                        if (p2.msgType == MSG_PLEASE_WAIT) continue;
                        if (p2.hiProto == PROTO_BMP5 && p2.tranNbr == tran) {
                            payload.insert(payload.end(), p2.raw.begin() + 2, p2.raw.end());
                            if (p2.expMore == 0) break;
                        }
                    }
                }

                if (payload.size() >= 3) {
                    size_t off = 0;
                    while (off < payload.size() && payload[off] != 0x00) {
                        off++;
                    }
                    if (off < payload.size()) {
                        off++;
                    }
                    if (off + 5 + 2 <= payload.size()) {
                        off += 5;
                        outDefSig = (uint16_t(payload[off]) << 8) | payload[off + 1];
                    } else if (payload.size() >= 3) {
                        outDefSig = (uint16_t(payload[payload.size() - 2]) << 8) | payload[payload.size() - 1];
                    }
                    Serial.printf("GetTableDef[%d] parsed DefSig=0x%04X\n", tableNbr, outDefSig);
                    return true;
                }
                return false;
            }
        }
        return false;
    }

    static bool collectLatest(Stream* s, bool isSerial, uint16_t tableNbr, uint16_t tableDefSig, uint16_t destNode, RawRecord& outRec) {
        uint8_t tran;
        std::vector<uint8_t> pkt = collectDataPacket(tableNbr, tableDefSig, tran, destNode);
        writePacket(s, pkt, isSerial);

        unsigned long start = millis();
        while (millis() - start < 10000) {
            std::vector<uint8_t> raw;
            if (!readPacket(s, 6000, raw)) {
                return false;
            }
            Packet p;
            if (!decodePacket(raw, p)) continue;
            if (p.msgType == MSG_PLEASE_WAIT) continue;
            if (p.msgType == MSG_COLLECT_RESP && p.tranNbr == tran) {
                if (p.raw.size() < 3) return false;
                outRec.respCode = p.raw[2];
                if (outRec.respCode != 0) {
                    Serial.printf("Collect data error response code: %d\n", outRec.respCode);
                    return false;
                }
                std::vector<uint8_t> payload(p.raw.begin() + 3, p.raw.end());
                if (payload.size() < 16) return false;
                outRec.tableNbr = tableNbr;
                outRec.tableDefSig = (uint16_t(payload[0]) << 8) | payload[1];
                outRec.recordNbr = (uint32_t(payload[2]) << 24) | (uint32_t(payload[3]) << 16) | (uint32_t(payload[4]) << 8) | payload[5];
                outRec.nbrOfRecs = (uint16_t(payload[6]) << 8) | payload[7];
                outRec.seconds1990 = (uint32_t(payload[8]) << 24) | (uint32_t(payload[9]) << 16) | (uint32_t(payload[10]) << 8) | payload[11];
                outRec.nanoseconds = (uint32_t(payload[12]) << 24) | (uint32_t(payload[13]) << 16) | (uint32_t(payload[14]) << 8) | payload[15];
                
                decodeFields(payload.data() + 16, payload.size() - 16, outRec.fields);
                return true;
            }
        }
        return false;
    }
};
