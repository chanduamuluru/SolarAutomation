// RTU_Slave/ModbusSlave.h

#ifndef MODBUS_SLAVE_H
#define MODBUS_SLAVE_H

#include <Arduino.h>

class ModbusSlaveClass {
public:
    ModbusSlaveClass();
    void begin(uint8_t slaveId, Stream& serial, int deRePin);
    void poll(uint16_t* regs, size_t regsSize);

private:
    uint8_t _slaveId;
    Stream* _serial;
    int _deRePin;
    uint8_t _buf[256];
    size_t _bufLen;
    unsigned long _lastReadTime;

    uint16_t calculateCRC(const uint8_t* buf, size_t len);
    void processBuffer(uint16_t* regs, size_t regsSize);
    void sendFC3Response(uint16_t startAddress, uint16_t quantity, uint16_t* regs, size_t regsSize);
    void sendResponse(const uint8_t* data, size_t len);
};

extern ModbusSlaveClass ModbusSlave;

#endif // MODBUS_SLAVE_H
