// RTU_Slave/ModbusSlave.cpp

#include "ModbusSlave.h"

ModbusSlaveClass::ModbusSlaveClass() 
    : _slaveId(0), _serial(nullptr), _deRePin(-1), _bufLen(0), _lastReadTime(0) {}

void ModbusSlaveClass::begin(uint8_t slaveId, Stream& serial, int deRePin) {
    _slaveId = slaveId;
    _serial = &serial;
    _deRePin = deRePin;
    _bufLen = 0;

    pinMode(_deRePin, OUTPUT);
    digitalWrite(_deRePin, LOW); // Set to RX mode by default
}

uint16_t ModbusSlaveClass::calculateCRC(const uint8_t* buf, size_t len) {
    uint16_t crc = 0xFFFF;
    for (size_t pos = 0; pos < len; pos++) {
        crc ^= (uint16_t)buf[pos];
        for (int i = 8; i != 0; i--) {
            if ((crc & 0x0001) != 0) {
                crc >>= 1;
                crc ^= 0xA001;
            } else {
                crc >>= 1;
            }
        }
    }
    return crc;
}

void ModbusSlaveClass::poll(uint16_t* regs, size_t regsSize) {
    if (!_serial) return;

    bool gotBytes = false;
    while (_serial->available()) {
        gotBytes = true;
        uint8_t b = _serial->read();
        if (_bufLen < sizeof(_buf)) {
            _buf[_bufLen++] = b;
            _lastReadTime = millis();
        } else {
            // Buffer overflow precaution: discard first byte to make room
            memmove(_buf, _buf + 1, sizeof(_buf) - 1);
            _buf[sizeof(_buf) - 1] = b;
            _lastReadTime = millis();
        }
    }

    // Standard Modbus RTU end-of-frame is defined as 3.5 character times of silence.
    // At 9600 bps, this is ~4ms. We check if 10ms has passed since the last character.
    if (_bufLen > 0 && (millis() - _lastReadTime > 10)) {
        processBuffer(regs, regsSize);
    }
}

void ModbusSlaveClass::processBuffer(uint16_t* regs, size_t regsSize) {
    // Print the raw received buffer for diagnostics
    Serial.print("📥 [Modbus Slave RX] Raw packet: ");
    for (size_t i = 0; i < _bufLen; ++i) {
        Serial.printf("%02X ", _buf[i]);
    }
    Serial.println();

    // A valid Modbus RTU request is at least 8 bytes
    while (_bufLen >= 8) {
        if (_buf[0] == _slaveId) {
            uint8_t fc = _buf[1];
            if (fc == 0x03) { // Read Holding Registers
                uint16_t receivedCRC = _buf[6] | (_buf[7] << 8);
                uint16_t computedCRC = calculateCRC(_buf, 6);
                if (receivedCRC == computedCRC) {
                    uint16_t startAddress = (_buf[2] << 8) | _buf[3];
                    uint16_t quantity = (_buf[4] << 8) | _buf[5];
                    
                    Serial.printf("✅ [Modbus Slave] Valid FC3 Read! startAddress=%u, quantity=%u\n", startAddress, quantity);
                    sendFC3Response(startAddress, quantity, regs, regsSize);
                    
                    // Clear processed packet
                    _bufLen = 0;
                    return;
                } else {
                    Serial.printf("❌ [Modbus Slave] CRC Mismatch: Recv 0x%04X, Calc 0x%04X\n", receivedCRC, computedCRC);
                }
            } else if (fc == 0x06) { // Write Single Register (optional implementation)
                uint16_t receivedCRC = _buf[6] | (_buf[7] << 8);
                uint16_t computedCRC = calculateCRC(_buf, 6);
                if (receivedCRC == computedCRC) {
                    uint16_t address = (_buf[2] << 8) | _buf[3];
                    uint16_t value = (_buf[4] << 8) | _buf[5];
                    
                    if (address < regsSize) {
                        regs[address] = value;
                    }
                    
                    // Echo back the query as response
                    sendResponse(_buf, 8);
                    
                    _bufLen = 0;
                    return;
                }
            }
        }
        
        // If not addressed to us or invalid CRC, slide the window by 1 byte
        memmove(_buf, _buf + 1, _bufLen - 1);
        _bufLen--;
    }
}

void ModbusSlaveClass::sendFC3Response(uint16_t startAddress, uint16_t quantity, uint16_t* regs, size_t regsSize) {
    uint8_t response[260];
    response[0] = _slaveId;
    response[1] = 0x03;

    // Check bounds: Modbus max registers read is 125.
    if (quantity == 0 || quantity > 125 || (startAddress + quantity) > regsSize) {
        // Return Exception 0x02 (Illegal Data Address)
        response[1] = 0x83;
        response[2] = 0x02;
        uint16_t crc = calculateCRC(response, 3);
        response[3] = crc & 0xFF;
        response[4] = (crc >> 8) & 0xFF;
        sendResponse(response, 5);
        return;
    }

    uint8_t byteCount = quantity * 2;
    response[2] = byteCount;
    for (uint16_t i = 0; i < quantity; i++) {
        uint16_t val = regs[startAddress + i];
        response[3 + 2 * i] = (val >> 8) & 0xFF;
        response[4 + 2 * i] = val & 0xFF;
    }

    uint16_t crc = calculateCRC(response, 3 + byteCount);
    response[3 + byteCount] = crc & 0xFF;
    response[4 + byteCount] = (crc >> 8) & 0xFF;
    sendResponse(response, 5 + byteCount);
}

void ModbusSlaveClass::sendResponse(const uint8_t* data, size_t len) {
    digitalWrite(_deRePin, HIGH); // Enable TX
    delayMicroseconds(50); // Short stabilization delay

    _serial->write(data, len);
    _serial->flush(); // Block until hardware TX buffer is empty

    // On ESP32 at 9600 baud, allow final bits of stop byte to leave UART hardware before disabling TX
    delay(5);
    
    digitalWrite(_deRePin, LOW); // Return to RX mode
}

ModbusSlaveClass ModbusSlave;
