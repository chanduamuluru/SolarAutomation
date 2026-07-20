// RTU_Slave.ino — IOCL Retail Outlet Modbus RTU Slave Simulator
//
// Simulates real-world IOCL petrol station RTU devices over RS-485 Modbus RTU.
//
// SLAVE_ID 1 = Underground Storage Tank (UST) / ATG Monitor
//   Registers: Tank levels, volumes, temperatures, water bottoms, ullage, alarms
//
// SLAVE_ID 2 = Fuel Dispenser Controller
//   Registers: Flow rates, nozzle status, cumulative volumes, prices, transactions
//
// Change SLAVE_ID below to select which device this board simulates.
// Flash a separate Arduino/ESP board with SLAVE_ID 2 for the dispenser side.
//
// Wiring (RS-485 transceiver, e.g. MAX485):
//   RXD2     → RO  (Receiver Output)
//   TXD2     → DI  (Driver Input)
//   RS485_DE_RE → DE + RE (tied together)

#include <Arduino.h>
#include "ModbusSlave.h"

// ==== USER CONFIGURATION ====
#define SLAVE_ID         1      // 1 = UST/ATG Monitor | 2 = Dispenser Controller
#define UPDATE_INTERVAL  1000   // ms — how often simulated registers are refreshed

#define RXD2         2    // Serial2 RX  → connect to MAX485 RO
#define TXD2         1    // Serial2 TX  → connect to MAX485 DI
#define RS485_DE_RE  4     // MAX485 DE + RE tied together
// ==== END USER CONFIGURATION ====

// ─────────────────────────────────────────────────────────────────────────────
// REGISTER MAP — Slave 1: Underground Storage Tank (UST) / ATG Monitor
// ─────────────────────────────────────────────────────────────────────────────
// Reg  0 : MS (Petrol) Tank Level            (mm)        0 – 2400
// Reg  1 : HSD (Diesel) Tank Level           (mm)        0 – 2400
// Reg  2 : MS Water Bottom Level             (mm)        0 – 150
// Reg  3 : HSD Water Bottom Level            (mm)        0 – 150
// Reg  4 : MS Product Temperature            (°C × 10)   250 – 400
// Reg  5 : HSD Product Temperature           (°C × 10)   250 – 400
// Reg  6 : MS Net Volume in Tank             (Litres)    0 – 60000
// Reg  7 : HSD Net Volume in Tank            (Litres)    0 – 50000
// Reg  8 : MS Tank Status   0=OK 1=Low 2=High 3=Leak 4=Fault
// Reg  9 : HSD Tank Status  0=OK 1=Low 2=High 3=Leak 4=Fault
// Reg 10 : MS Ullage (available free space)  (Litres)
// Reg 11 : HSD Ullage                        (Litres)
// Reg 12 : Ambient Temperature               (°C × 10)   280 – 450
// Reg 13 : ATG Alarm Bitmask (0=none)
// Reg 14 : Power Source  0=Grid 1=Generator 2=Both
// Reg 15 : Generator Run Hours (today)
// Reg 16 : MS Density                        (kg/m³ × 10)  7200–7500
// Reg 17 : HSD Density                       (kg/m³ × 10)  8200–8600
// Reg 18 : Sump Sensor Status  0=Dry 1=Wet(Leak detected)
// Reg 19 : Reserved

// ─────────────────────────────────────────────────────────────────────────────
// REGISTER MAP — Slave 2: Fuel Dispenser Controller
// ─────────────────────────────────────────────────────────────────────────────
// Reg  0 : Dispenser 1 Flow Rate             (L/min × 10)  0 – 450
// Reg  1 : Dispenser 2 Flow Rate             (L/min × 10)  0 – 450
// Reg  2 : Dispenser 3 Flow Rate             (L/min × 10)  0 – 450
// Reg  3 : Dispenser 4 Flow Rate             (L/min × 10)  0 – 450
// Reg  4 : Dispenser 1 Nozzle Status  0=Idle 1=Dispensing 2=Fault
// Reg  5 : Dispenser 2 Nozzle Status
// Reg  6 : Dispenser 3 Nozzle Status
// Reg  7 : Dispenser 4 Nozzle Status
// Reg  8 : Dispenser 1 Volume Today          (Litres, rolls at 65535)
// Reg  9 : Dispenser 2 Volume Today          (Litres)
// Reg 10 : Dispenser 3 Volume Today          (Litres)
// Reg 11 : Dispenser 4 Volume Today          (Litres)
// Reg 12 : MS Selling Price                  (paise/L)  e.g. 10685 = ₹106.85
// Reg 13 : HSD Selling Price                 (paise/L)  e.g.  9380 = ₹93.80
// Reg 14 : Total Transactions Today
// Reg 15 : Dispenser Fault Bitmask (bit n = dispenser n+1 fault)
// Reg 16 : MS Nozzle Preset Volume           (Litres)   200 / 500 / 1000
// Reg 17 : HSD Nozzle Preset Volume          (Litres)
// Reg 18 : Emergency Stop Status  0=Normal 1=EStop Active
// Reg 19 : Reserved

uint16_t holdingRegs[40];
unsigned long lastUpdate = 0;

// ─── Slave 1: Simulation state ───────────────────────────────────────────────
uint16_t ms_volume   = 28500;  // Litres (starts around 47% full, 60kL tank)
uint16_t hsd_volume  = 18200;  // Litres (starts around 36% full, 50kL tank)
uint8_t  powerSource = 0;      // 0 = Grid
uint16_t genHours    = 0;

// ─── Slave 2: Simulation state ───────────────────────────────────────────────
uint8_t  dispState[4]    = {0, 0, 0, 0}; // 0=Idle, 1=Dispensing
uint16_t dispVolToday[4] = {0, 0, 0, 0}; // Cumulative litres dispensed today
uint16_t transactions    = 0;
uint8_t  faultMask       = 0;

// ─────────────────────────────────────────────────────────────────────────────
void updateUST() {
  // Gradually drain tanks — simulate fuel sales
  // MS drains faster (higher demand)
  if (random(0, 5) < 3) {
    if (ms_volume  > 2000) {
      ms_volume  -= random(2, 12);  // ~2–12 L per second
    } else {
      // Tank empty / low reserve reached — simulate fuel truck delivery!
      ms_volume = 55000;
      Serial.println(F("🚛 [SIM] MS Petrol Tank refilled via delivery truck!"));
    }

    if (hsd_volume > 1500) {
      hsd_volume -= random(1, 7);
    } else {
      // Tank empty / low reserve reached — simulate fuel truck delivery!
      hsd_volume = 45000;
      Serial.println(F("🚛 [SIM] HSD Diesel Tank refilled via delivery truck!"));
    }
  }

  // Derive tank level from volume (cylindrical horizontal tank geometry approximation)
  // MS tank: 60,000 L capacity → 2400 mm depth
  uint16_t ms_level  = (uint16_t)((uint32_t)ms_volume  * 2400UL / 60000UL);
  // HSD tank: 50,000 L capacity → 2400 mm depth
  uint16_t hsd_level = (uint16_t)((uint32_t)hsd_volume * 2400UL / 50000UL);

  // Tank status logic
  uint8_t ms_status  = (ms_volume  < 3000) ? 1 : (ms_volume  > 58000) ? 2 : 0;
  uint8_t hsd_status = (hsd_volume < 2000) ? 1 : (hsd_volume > 48000) ? 2 : 0;

  holdingRegs[0]  = ms_level;
  holdingRegs[1]  = hsd_level;
  holdingRegs[2]  = (uint16_t)random(2, 15);            // MS water bottom mm (small trace)
  holdingRegs[3]  = (uint16_t)random(0, 8);             // HSD water bottom mm
  holdingRegs[4]  = (uint16_t)random(290, 360);         // MS temp °C×10 (29.0–36.0°C)
  holdingRegs[5]  = (uint16_t)random(285, 352);         // HSD temp °C×10
  holdingRegs[6]  = ms_volume;
  holdingRegs[7]  = hsd_volume;
  holdingRegs[8]  = ms_status;
  holdingRegs[9]  = hsd_status;
  holdingRegs[10] = 60000 - ms_volume;                  // MS ullage
  holdingRegs[11] = 50000 - hsd_volume;                 // HSD ullage
  holdingRegs[12] = (uint16_t)random(315, 420);         // Ambient temp °C×10 (31.5–42.0°C)
  holdingRegs[13] = (ms_status == 1 || hsd_status == 1) ? 0x0001 : 0x0000; // Low alarm
  holdingRegs[14] = powerSource;
  holdingRegs[15] = genHours;
  holdingRegs[16] = (uint16_t)random(7200, 7280);       // MS density kg/m³×10
  holdingRegs[17] = (uint16_t)random(8240, 8320);       // HSD density kg/m³×10
  holdingRegs[18] = 0;                                   // Sump dry — no leak

  Serial.printf("[UST] MS=%uL(%umm) HSD=%uL(%umm) Amb=%.1f°C\n",
    ms_volume, ms_level, hsd_volume, hsd_level,
    holdingRegs[12] / 10.0f);
}

// ─────────────────────────────────────────────────────────────────────────────
void updateDispensers() {
  static unsigned long lastToggle[4] = {0, 0, 0, 0};
  unsigned long now = millis();

  for (int i = 0; i < 4; i++) {
    if (now - lastToggle[i] > 15000) { // every 15s, randomly toggle
      lastToggle[i] = now;
      if (dispState[i] == 0 && random(0, 3) < 2) {
        dispState[i] = 1;   // start dispensing
      } else if (dispState[i] == 1) {
        dispState[i] = 0;   // stop dispensing
        transactions++;
      }
    }
    // Accumulate volume while dispensing
    if (dispState[i] == 1) {
      // ~35–45 L/min → ~0.6–0.75 L per second
      dispVolToday[i] += (uint16_t)random(4, 8); // × 0.1 L resolution
    }
  }

  // Flow rate registers (offset by 19)
  holdingRegs[19] = dispState[0] ? (uint16_t)random(380, 450) : 0;  // ~38–45 L/min×10
  holdingRegs[20] = dispState[1] ? (uint16_t)random(380, 445) : 0;
  holdingRegs[21] = dispState[2] ? (uint16_t)random(375, 440) : 0;
  holdingRegs[22] = dispState[3] ? (uint16_t)random(385, 450) : 0;

  // Nozzle status
  holdingRegs[23] = dispState[0];
  holdingRegs[24] = dispState[1];
  holdingRegs[25] = dispState[2];
  holdingRegs[26] = dispState[3];

  // Volume dispensed today (capped at uint16 max)
  holdingRegs[27] = min(dispVolToday[0], (uint16_t)65000);
  holdingRegs[28] = min(dispVolToday[1], (uint16_t)65000);
  holdingRegs[29] = min(dispVolToday[2], (uint16_t)65000);
  holdingRegs[30] = min(dispVolToday[3], (uint16_t)65000);

  // Fuel prices (fixed — updated manually via SCADA)
  holdingRegs[31] = 10685;   // MS  ₹106.85/L
  holdingRegs[32] = 9380;    // HSD ₹93.80/L

  holdingRegs[33] = transactions;
  holdingRegs[34] = faultMask;   // 0 = no faults
  holdingRegs[35] = 500;         // MS preset 500L
  holdingRegs[36] = 200;         // HSD preset 200L
  holdingRegs[37] = 0;           // No emergency stop
  holdingRegs[38] = 0;
  holdingRegs[39] = 0;

  Serial.printf("[DISP] D1=%s D2=%s D3=%s D4=%s Trans=%u\n",
    dispState[0] ? "DISP" : "idle",
    dispState[1] ? "DISP" : "idle",
    dispState[2] ? "DISP" : "idle",
    dispState[3] ? "DISP" : "idle",
    transactions);
}

void setup() {
  Serial.begin(115200);
  // Wait up to 3 seconds for Serial port to connect (needed for USB CDC on ESP32-S3)
  unsigned long startSerial = millis();
  while (!Serial && (millis() - startSerial < 3000)) {
    delay(10);
  }

  pinMode(RS485_DE_RE, OUTPUT);
  digitalWrite(RS485_DE_RE, LOW);

  Serial2.begin(9600, SERIAL_8N1, RXD2, TXD2);
  ModbusSlave.begin(SLAVE_ID, Serial2, RS485_DE_RE);

  for (uint8_t i = 0; i < 40; ++i) holdingRegs[i] = 0;
  randomSeed(analogRead(0));

  // Populate initial register values before first poll (run both)
  updateUST();
  updateDispensers();

  lastUpdate = millis();
  Serial.printf("✅ IOCL RTU Slave started — Slave ID: %d (Simulating both UST/ATG and Dispensers)\n", SLAVE_ID);
}

// ─────────────────────────────────────────────────────────────────────────────
void loop() {
  unsigned long now = millis();
  if (now - lastUpdate >= UPDATE_INTERVAL) {
    lastUpdate = now;
    updateUST();
    updateDispensers();
  }
  ModbusSlave.poll(holdingRegs, 40);
}
