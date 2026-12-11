# MongoDB Database Integration Guide
**AI-Based Real-Time Monitoring of Training Centres (Problem Statement 95)**

This document details the complete MongoDB database integration implemented for the application.

---

## 1. Architecture Overview

The application is structured into a secure full-stack architecture:

```
smart-school-erp/
├── .env                       # Environment variables (DB URI, PORT, JWT Secret)
├── .env.example               # Configuration template
├── package.json               # Node.js dependencies (Mongoose, Express, Bcrypt, JWT, Cors)
├── server.js                  # Main Express & API server entry point
├── start-server.bat           # 1-click startup launcher for Windows
├── server/
│   ├── config/
│   │   └── db.js              # Reusable MongoDB connection module with auto-reconnect
│   ├── models/                # Mongoose Models (Collections)
│   │   ├── User.js            # User accounts, RBAC, bcrypt password hashing
│   │   ├── Centre.js          # Training centre records
│   │   ├── Student.js         # Trainee registry with 128-float face descriptors
│   │   ├── Attendance.js      # AI biometric face recognition & manual logs
│   │   ├── Infrastructure.js  # Lab assets, CCTV, computers, compliance scores
│   │   ├── Fee.js             # Training grants, stipends, and fee ledgers
│   │   ├── Notification.js    # Centre alerts and telemetry logs
│   │   ├── AcademicClass.js   # Batches, lab schedules, curricula
│   │   ├── Teacher.js         # Trainers and faculty registry
│   │   └── Setting.js         # Centre settings & AI parameters
│   ├── routes/                # REST API Endpoints
│   │   ├── authRoutes.js      # /api/auth (login, register, me, users)
│   │   ├── studentRoutes.js   # /api/students (CRUD, biometric descriptor saving)
│   │   ├── attendanceRoutes.js# /api/attendance (real-time marking, daily summary)
│   │   ├── infraRoutes.js     # /api/infrastructure (assets, live compliance score)
│   │   ├── feeRoutes.js       # /api/fees (accounts, payment receipt generation)
│   │   ├── notificationRoutes.js # /api/notifications (alerts, mark as read)
│   │   ├── academicRoutes.js  # /api/academics (batches, trainers)
│   │   ├── settingRoutes.js   # /api/settings (profile, threshold)
│   │   └── statsRoutes.js     # /api/stats (real-time MongoDB aggregations)
│   └── seed.js                # Auto-seeding script with demo accounts & initial datasets
├── erp-core.js                # Client API data layer & real-time DB sync engine
├── dashboard.js               # Executive dashboard controller (calculates from MongoDB)
└── index.html                 # Executive dashboard UI with MongoDB status badge
```

---

## 2. Database Connection

The database connection is managed by `server/config/db.js` using Mongoose:
- **Local MongoDB**: `mongodb://127.0.0.1:27017/ai_centre_monitor` (Auto-detected and configured)
- **MongoDB Atlas (Cloud)**: Easily enabled by changing `MONGODB_URI` in `.env`:
  ```env
  MONGODB_URI=mongodb+srv://<username>:<password>@cluster0.mongodb.net/ai_centre_monitor?retryWrites=true&w=majority
  ```
- **Connection Features**:
  - Auto-reconnect on connection drops
  - Connection lifecycle monitoring (`connected`, `error`, `disconnected`, `reconnected`)
  - Graceful process termination (`SIGINT`, `SIGTERM`)
  - Server health probe at `/api/health`

---

## 3. Security Implementation

1. **Password Hashing**:
   - Stored in MongoDB using **bcrypt** (10 salt rounds).
   - Plaintext passwords are never saved.
   - User JSON serialization automatically strips the `password` field from API responses.
2. **Authentication**:
   - Secure JWT tokens (`/api/auth/login`) with role-based access control (`Admin`, `Principal`, `Accountant`, `Teacher`).
3. **Environment Security**:
   - All connection strings and secrets are kept in `.env`.
   - Never exposed to client-side code.

---

## 4. REST API Reference

| Endpoint | Method | Description |
|---|---|---|
| `/api/health` | GET | Returns database connection status and server health |
| `/api/auth/login` | POST | Authenticates user against MongoDB with bcrypt |
| `/api/auth/register` | POST | Registers a new user account with hashed password |
| `/api/students` | GET, POST | List students or enrol a new candidate |
| `/api/students/:id` | GET, PUT, DELETE | Get, update (including face descriptors), or delete candidate |
| `/api/attendance` | GET, POST | Query attendance logs or mark new scan |
| `/api/attendance/today` | GET | Today's present/absent counts and percentage from MongoDB |
| `/api/attendance/bulk` | POST | Bulk attendance regularization |
| `/api/infrastructure` | GET, POST | Asset registry |
| `/api/infrastructure/summary/compliance` | GET | Real-time compliance score calculation |
| `/api/infrastructure/:id` | PUT, DELETE | Update asset condition or delete item |
| `/api/fees` | GET, POST | Fee accounts and ledger structures |
| `/api/fees/:studentId/payment` | POST | Record payment and generate receipt number |
| `/api/notifications` | GET, POST, DELETE | Notifications and alerts |
| `/api/notifications/:id/read` | PATCH | Mark single alert as read |
| `/api/notifications/read-all` | PATCH | Mark all alerts as read |
| `/api/academics/classes` | GET, POST, PUT, DELETE | Training batches and lab timetables |
| `/api/academics/teachers` | GET, POST, PUT, DELETE | Trainers and faculty records |
| `/api/settings` | GET, PUT | Centre profile and AI parameters |
| `/api/stats/dashboard` | GET | Live executive stats calculated from MongoDB |

---

## 5. How to Run

### Option A: Using the Launcher (Windows)
Double-click `start-server.bat` in the project folder.

### Option B: Using the Command Line
```powershell
cd C:\Users\manso\.gemini\antigravity\scratch\smart-school-erp
.\node.cmd server.js
```

The application will be accessible at:
- Web Application: **http://localhost:5000**
- API Healthcheck: **http://localhost:5000/api/health**
- REST Endpoints: **http://localhost:5000/api/**

---

## 6. Default Demo Credentials (Hashed in MongoDB)

| Username | Password | Role | Access Level |
|---|---|---|---|
| `admin` | `admin123` | Admin | Full System Access |
| `principal` | `principal123` | Principal | Academic & Monitoring View |
| `accountant` | `acc123` | Accountant | Financial & Fee Records |
| `teacher` | `teach123` | Teacher | Attendance & Marksheet Access |
