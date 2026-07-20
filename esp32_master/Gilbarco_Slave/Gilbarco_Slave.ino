// Gilbarco_Slave.ino — IOCL Retail Outlet Gilbarco Dispenser Simulator
//
// Simulates a Gilbarco two-nozzle dispenser over RS-485.
// Used to test the ESP32 Gateway's Gilbarco Sniffer engine.
//
// Wiring (RS-485 transceiver, e.g. MAX485):
//   RXD2     → RO  (Receiver Output)
//   TXD2     → DI  (Driver Input)
//   RS485_DE_RE → DE + RE (tied together)
//
// Operation Modes:
// 1. PASSIVE SLAVE MODE (Default):
//    The simulator behaves as a real dispenser. It listens on Serial2 for poll commands 
//    (e.g., 01 41 53 7F [cs]) and responds. It transitions through a fueling state machine 
//    (IDLE -> CALL -> AUTHORIZED -> FUELING -> PAYABLE -> IDLE) on a timer.
//
// 2. ACTIVE BROADCAST DEMO MODE:
//    If DEMO_MODE is set to true, the board automatically broadcasts both the master commands 
//    and the slave responses on the TX line. This allows verifying the sniffer with a single 
//    wire connected from this board's TX to the Gateway's RX2!
//
// GPIO pins configured for ESP32/ESP32-S3 below.

#include <Arduino.h>

// ==== USER CONFIGURATION ====
#define RXD2          2    // Serial2 RX
#define TXD2          1   // Serial2 TX
#define RS485_DE_RE   4     // MAX485 DE + RE control pin
#define ACTIVE_DE     HIGH  // Transmit mode control level

// Set to true to broadcast the full conversation (Master + Slave) on the serial TX.
// This is perfect for debugging the Gateway sniffer with a single wire connection.
bool DEMO_MODE = true; 

// Simulated Nozzle Addresses
#define NOZZLE_1_ADDR 0x41  // Nozzle 1 Address (Nozzle ID = 1)
#define NOZZLE_2_ADDR 0x42  // Nozzle 2 Address (Nozzle ID = 2)

// State Transition Intervals (ms)
#define INTERVAL_IDLE       15000  // 15 seconds in IDLE before starting next call
#define INTERVAL_CALL       8000   // 8 seconds in CALL waiting for authorization
#define INTERVAL_AUTH       3000   // 3 seconds in AUTHORIZED before starting pump
#define INTERVAL_PUMP_START 3000   // 3 seconds in PUMP STARTED before fueling starts
#define INTERVAL_FUELING    15000  // 15 seconds fueling duration
// ==== END USER CONFIGURATION ====

// State definitions
enum NozzleState {
    STATE_IDLE = 0,
    STATE_CALL = 1,
    STATE_AUTHORIZED = 2,
    STATE_PUMP_STARTED = 3,
    STATE_FUELING = 4,
    STATE_PAYABLE = 5
};

// Nozzle context structure
struct SimulatedNozzle {
    uint8_t address;
    uint8_t nozzleId;
    NozzleState state;
    unsigned long stateTimer;
    
    // Telemetry values
    float price;
    float volume;
    float amount;
    
    // Totalizers
    double totalVol;
    double totalAmt;
    
    // Sub-stage inside PAYABLE state
    // 0 = Needs to send Price/Volume/Amount payload
    // 1 = Needs to send End Volume Totalizer
    // 2 = Needs to send End Amount Totalizer
    uint8_t payableStage;
};

SimulatedNozzle nozzle1 = { NOZZLE_1_ADDR, 1, STATE_IDLE, 0, 106.85, 0.0, 0.0, 136243.800, 12347739.09, 0 };
SimulatedNozzle nozzle2 = { NOZZLE_2_ADDR, 2, STATE_IDLE, 0, 93.80,  0.0, 0.0, 54312.400,   4896324.75,  0 };

unsigned long lastTick = 0;
unsigned long lastDemoBroadcast = 0;
uint8_t rxBuffer[64];
uint8_t rxIndex = 0;

// Helper to compute XOR checksum of a byte vector/array
uint8_t calculateXOR(const uint8_t* data, size_t len) {
    uint8_t cs = 0;
    for (size_t i = 0; i < len; ++i) {
        cs ^= data[i];
    }
    return cs;
}

// Set RS-485 to Transmit mode
void setTransmitMode() {
    digitalWrite(RS485_DE_RE, ACTIVE_DE);
    delayMicroseconds(50); // settling time
}

// Set RS-485 to Receive mode
void setReceiveMode() {
    Serial2.flush(); // wait for complete transmission
    delayMicroseconds(200);
    digitalWrite(RS485_DE_RE, !ACTIVE_DE);
}

// Helper to send a raw Gilbarco packet
void sendGilbarcoPacket(const uint8_t* payload, size_t len, bool isBroadcast = false) {
    // If we are in normal slave mode, or if we are simulating the conversation in Demo mode
    if (!isBroadcast) {
        setTransmitMode();
    }
    
    // A Gilbarco packet is always bracketed: [0x01] [payload...] [0x7F] [checksum]
    uint8_t header = 0x01;
    uint8_t footer = 0x7F;
    
    // Compute checksum
    uint8_t cs = header;
    for (size_t i = 0; i < len; ++i) {
        cs ^= payload[i];
    }
    cs ^= footer;
    
    Serial2.write(header);
    Serial2.write(payload, len);
    Serial2.write(footer);
    Serial2.write(cs);
    
    if (!isBroadcast) {
        setReceiveMode();
    }
}

// Format status bytes based on current state
size_t getStatusBytes(SimulatedNozzle& n, uint8_t* outBuf) {
    switch (n.state) {
        case STATE_IDLE:
            outBuf[0] = 0x85;
            outBuf[1] = 0x30;
            return 2;
        case STATE_CALL:
            outBuf[0] = 0x84;
            outBuf[1] = 0x31;
            return 2;
        case STATE_AUTHORIZED:
            outBuf[0] = 0x59;
            return 1;
        case STATE_PUMP_STARTED:
            outBuf[0] = 0x84;
            outBuf[1] = 0x3B;
            return 2;
        case STATE_FUELING:
            outBuf[0] = 0x86;
            outBuf[1] = 0x33;
            return 2;
        case STATE_PAYABLE:
            outBuf[0] = 0x85;
            outBuf[1] = 0x34;
            return 2;
        default:
            outBuf[0] = 0x85;
            outBuf[1] = 0x30;
            return 2;
    }
}

// Handle transition of states for simulated nozzles
void updateNozzleState(SimulatedNozzle& n, unsigned long now) {
    if (n.stateTimer == 0) n.stateTimer = now;
    
    switch (n.state) {
        case STATE_IDLE:
            if (now - n.stateTimer >= INTERVAL_IDLE) {
                n.state = STATE_CALL;
                n.stateTimer = now;
                n.volume = 0.0;
                n.amount = 0.0;
                n.payableStage = 0;
                Serial.printf("⚡ [SIM] Nozzle %d: Lifted (CALL)\n", n.nozzleId);
            }
            break;
            
        case STATE_CALL:
            // Auto-authorize if in demo mode or left long enough
            if (now - n.stateTimer >= INTERVAL_CALL) {
                n.state = STATE_AUTHORIZED;
                n.stateTimer = now;
                Serial.printf("⚡ [SIM] Nozzle %d: Authorized (AUTH)\n", n.nozzleId);
            }
            break;
            
        case STATE_AUTHORIZED:
            if (now - n.stateTimer >= INTERVAL_AUTH) {
                n.state = STATE_PUMP_STARTED;
                n.stateTimer = now;
                Serial.printf("⚡ [SIM] Nozzle %d: Motor Started (PUMP STARTED)\n", n.nozzleId);
            }
            break;
            
        case STATE_PUMP_STARTED:
            if (now - n.stateTimer >= INTERVAL_PUMP_START) {
                n.state = STATE_FUELING;
                n.stateTimer = now;
                Serial.printf("⚡ [SIM] Nozzle %d: Fueling Initiated\n", n.nozzleId);
            }
            break;
            
        case STATE_FUELING:
            {
                unsigned long elapsed = now - n.stateTimer;
                if (elapsed >= INTERVAL_FUELING) {
                    n.state = STATE_PAYABLE;
                    n.stateTimer = now;
                    // Finalize calculations
                    n.amount = n.volume * n.price;
                    Serial.printf("⚡ [SIM] Nozzle %d: Fueling Done. Volume: %.2f L, Amount: %.2f INR (PAYABLE)\n", 
                                  n.nozzleId, n.volume, n.amount);
                } else {
                    // Accumulate volume: ~0.5 L per second
                    n.volume = (elapsed / 1000.0) * 0.5;
                    n.amount = n.volume * n.price;
                }
            }
            break;
            
        case STATE_PAYABLE:
            // Remains in payable state until finalized by master (CMD 0x46 / clear transaction)
            break;
    }
}

// Generate the response payload to a master command
void handleNozzleCommand(SimulatedNozzle& n, uint8_t cmd) {
    uint8_t resp[64];
    size_t respLen = 0;
    
    // Header bytes: [Address]
    resp[respLen++] = n.address;
    
    // Get current status bytes
    uint8_t statusBuf[4];
    size_t statusLen = getStatusBytes(n, statusBuf);
    
    for (size_t i = 0; i < statusLen; ++i) {
        resp[respLen++] = statusBuf[i];
    }
    
    if (cmd == 0x53) { // STATUS POLL
        // Normal status response has no payload
        sendGilbarcoPacket(resp, respLen);
        Serial.printf("[SIM RX] Poll -> Response Sent for Nozzle %d (State: %d)\n", n.nozzleId, n.state);
        
    } else if (cmd == 0x52) { // DATA REQUEST
        if (n.state == STATE_PAYABLE) {
            // Price: 7 chars (e.g. 0090.99), Vol: 9 chars (e.g. 000000.66), Amt: 9 chars (e.g. 000060.00)
            char payloadStr[32];
            snprintf(payloadStr, sizeof(payloadStr), "%07.2f%09.2f%09.2f", n.price, n.volume, n.amount);
            
            for (size_t i = 0; i < strlen(payloadStr); ++i) {
                resp[respLen++] = (uint8_t)payloadStr[i];
            }
            n.payableStage = 1; // move to volume totalizer stage
        }
        sendGilbarcoPacket(resp, respLen);
        Serial.printf("[SIM RX] Data Request -> Transaction Telemetry Sent for Nozzle %d\n", n.nozzleId);
        
    } else if (cmd == 0x54) { // VOL TOTALS (RESP_54)
        if (n.state == STATE_PAYABLE) {
            // Vol Totals format: 14 chars (e.g. 0000136243.800)
            char payloadStr[32];
            snprintf(payloadStr, sizeof(payloadStr), "%014.3f", n.totalVol);
            
            for (size_t i = 0; i < strlen(payloadStr); ++i) {
                resp[respLen++] = (uint8_t)payloadStr[i];
            }
            n.payableStage = 2; // move to amount totalizer stage
        }
        sendGilbarcoPacket(resp, respLen);
        Serial.printf("[SIM RX] Get Vol Totals -> Volume Totalizer Sent for Nozzle %d\n", n.nozzleId);
        
    } else if (cmd == 0x4D) { // AMT TOTALS (GET TOTALS)
        if (n.state == STATE_PAYABLE) {
            // Amt Totals format: 14 chars (e.g. 00012347739.09)
            char payloadStr[32];
            snprintf(payloadStr, sizeof(payloadStr), "%014.2f", n.totalAmt);
            
            for (size_t i = 0; i < strlen(payloadStr); ++i) {
                resp[respLen++] = (uint8_t)payloadStr[i];
            }
        }
        sendGilbarcoPacket(resp, respLen);
        Serial.printf("[SIM RX] Get Amt Totals -> Amount Totalizer Sent for Nozzle %d\n", n.nozzleId);
        
    } else if (cmd == 0x46) { // FINALIZE/CLEAR TRANSACTION
        // Acknowledge finalization, update totals, and transition back to idle
        if (n.state == STATE_PAYABLE) {
            n.totalVol += n.volume;
            n.totalAmt += n.amount;
            n.state = STATE_IDLE;
            n.stateTimer = millis();
            
            // Response format for clear acknowledgement is often status code 0x59 (AUTH/ACK)
            respLen = 1;
            resp[0] = n.address;
            resp[1] = 0x59;
            respLen = 2;
        }
        sendGilbarcoPacket(resp, respLen);
        Serial.printf("🏁 [SIM RX] Finalize -> Transaction Acknowledged. Nozzle %d back to IDLE.\n", n.nozzleId);
        
    } else if (cmd == 0x50) { // PRICE DOWNLOAD
        // Read 7 characters from rxBuffer[3] onwards
        char priceStr[8];
        for (int i = 0; i < 7; ++i) {
            priceStr[i] = (char)rxBuffer[3 + i];
        }
        priceStr[7] = '\0';
        
        float newPrice = atof(priceStr);
        if (newPrice > 0.0) {
            n.price = newPrice;
            Serial.printf("⚡ [SIM RX] Price Download -> Updated Nozzle %d Price to %.2f\n", n.nozzleId, n.price);
        }
        
        // Reply with ACK (address + 0x59 ACK status)
        respLen = 0;
        resp[respLen++] = n.address;
        resp[respLen++] = 0x59; // ACK status
        sendGilbarcoPacket(resp, respLen);
        
    } else {
        // Unknown command, reply with standard status
        sendGilbarcoPacket(resp, respLen);
    }
}

// Parse received bytes over RS-485
void processSerialRx() {
    while (Serial2.available() > 0) {
        uint8_t b = Serial2.read();
        
        if (b == 0x01) {
            rxIndex = 0;
            rxBuffer[rxIndex++] = b;
        } else if (rxIndex > 0) {
            if (rxIndex < sizeof(rxBuffer)) {
                rxBuffer[rxIndex++] = b;
            } else {
                rxIndex = 0; // buffer overflow
            }
            
            // Check if packet completed: [0x01] ... [0x7F] [Checksum]
            if (rxIndex >= 4 && rxBuffer[rxIndex - 2] == 0x7F) {
                uint8_t cs = rxBuffer[rxIndex - 1];
                // Verify XOR checksum
                if (calculateXOR(rxBuffer, rxIndex - 1) == cs) {
                    uint8_t addr = rxBuffer[1];
                    uint8_t cmd = rxBuffer[2];
                    
                    if (addr == NOZZLE_1_ADDR) {
                        handleNozzleCommand(nozzle1, cmd);
                    } else if (addr == NOZZLE_2_ADDR) {
                        handleNozzleCommand(nozzle2, cmd);
                    }
                }
                rxIndex = 0; // reset
            }
        }
    }
}

// Simulate Master Polling and Slave Responses on Serial TX in a loop
void runDemoBroadcast(unsigned long now) {
    // Perform simulated polls/handshakes every 1.5 seconds
    if (now - lastDemoBroadcast < 1500) return;
    lastDemoBroadcast = now;
    
    // Pick active nozzle to broadcast
    static bool toggleNozzle = false;
    toggleNozzle = !toggleNozzle;
    SimulatedNozzle& n = toggleNozzle ? nozzle1 : nozzle2;
    
    setTransmitMode();
    
    // 1. Simulating Master sending Status Poll command: [0x01] [addr] [0x53] [0x7F] [checksum]
    uint8_t pollCmd[2] = { n.address, 0x53 };
    sendGilbarcoPacket(pollCmd, 2, true);
    
    delay(15); // simulate transmission gap
    
    // 2. Simulating Slave sending Response
    uint8_t statusBuf[4];
    size_t statusLen = getStatusBytes(n, statusBuf);
    
    uint8_t resp[64];
    size_t respLen = 0;
    resp[respLen++] = n.address;
    for (size_t i = 0; i < statusLen; ++i) {
        resp[respLen++] = statusBuf[i];
    }
    
    // Append payload if applicable
    if (n.state == STATE_PAYABLE) {
        if (n.payableStage == 0) {
            // Price, Vol, Amt
            char payloadStr[32];
            snprintf(payloadStr, sizeof(payloadStr), "%07.2f%09.2f%09.2f", n.price, n.volume, n.amount);
            for (size_t i = 0; i < strlen(payloadStr); ++i) {
                resp[respLen++] = (uint8_t)payloadStr[i];
            }
            sendGilbarcoPacket(resp, respLen, true);
            
            // Automatically queue totalizers in next demo polls
            n.payableStage = 1;
            
        } else if (n.payableStage == 1) {
            // Vol Totalizer
            char payloadStr[32];
            snprintf(payloadStr, sizeof(payloadStr), "%014.3f", n.totalVol);
            for (size_t i = 0; i < strlen(payloadStr); ++i) {
                resp[respLen++] = (uint8_t)payloadStr[i];
            }
            sendGilbarcoPacket(resp, respLen, true);
            n.payableStage = 2;
            
        } else if (n.payableStage == 2) {
            // Amt Totalizer
            char payloadStr[32];
            snprintf(payloadStr, sizeof(payloadStr), "%014.2f", n.totalAmt);
            for (size_t i = 0; i < strlen(payloadStr); ++i) {
                resp[respLen++] = (uint8_t)payloadStr[i];
            }
            sendGilbarcoPacket(resp, respLen, true);
            
            // Queue finalization command on next tick
            n.payableStage = 3;
            
        } else if (n.payableStage == 3) {
            // Send finalization command acknowledgement
            n.totalVol += n.volume;
            n.totalAmt += n.amount;
            n.state = STATE_IDLE;
            n.stateTimer = now;
            
            respLen = 0;
            resp[respLen++] = n.address;
            resp[respLen++] = 0x59; // AUTH/ACK
            sendGilbarcoPacket(resp, respLen, true);
            n.payableStage = 0;
        }
    } else {
        // Send simple status response
        sendGilbarcoPacket(resp, respLen, true);
    }
    
    setReceiveMode();
}

void setup() {
    Serial.begin(115200);
    
    // Wait up to 3s for USB Serial
    unsigned long startSerial = millis();
    while (!Serial && (millis() - startSerial < 3000)) {
        delay(10);
    }
    
    pinMode(RS485_DE_RE, OUTPUT);
    digitalWrite(RS485_DE_RE, LOW); // defaults to RX mode
    
    Serial2.begin(9600, SERIAL_8N1, RXD2, TXD2);
    
    Serial.println(F("\n============================================="));
    Serial.println(F("⛽ IOCL Gilbarco Dispenser Slave Simulator ⛽"));
    Serial.printf("Demo Mode Broadcast: %s\n", DEMO_MODE ? "ENABLED" : "DISABLED");
    Serial.printf("Serial2: 9600 Baud, RX=%d, TX=%d, DE_RE=%d\n", RXD2, TXD2, RS485_DE_RE);
    Serial.println(F("============================================="));
    
    lastTick = millis();
    lastDemoBroadcast = millis();
}

void loop() {
    unsigned long now = millis();
    
    // 1. Tick the nozzle state machine
    if (now - lastTick >= 1000) {
        lastTick = now;
        updateNozzleState(nozzle1, now);
        updateNozzleState(nozzle2, now);
    }
    
    // 2. Always listen to Master commands
    processSerialRx();
    
    // 3. Perform demo broadcast if enabled
    if (DEMO_MODE) {
        runDemoBroadcast(now);
    }
}
