# HCI Project (Angular + Node Express)

A modular, full-stack application setup tailored for Human-Computer Interaction (HCI) development, with an **Angular** frontend and a **Node.js Express (TypeScript)** backend.

---

## 📁 Project Structure

```text
.
├── client/                     # Angular Frontend Application
│   ├── src/
│   │   ├── app/
│   │   │   ├── core/           # Singleton services, interceptors, guards
│   │   │   │   ├── interceptors/ # HTTP interceptors (e.g. error.interceptor.ts)
│   │   │   │   └── services/     # Core services (e.g. api.service.ts)
│   │   │   ├── shared/         # Reusable UI components, pipes, directives
│   │   │   └── features/       # Feature pages & views
│   │   │       ├── auth/       # Login, registration, and pending approval
│   │   │       ├── student/    # Student learning portal
│   │   │       ├── instructor/ # Course authoring and grading
│   │   │       └── admin/     # User, course, and enrollment management
│   │   ├── environments/       # Environment configs (dev & prod)
│   │   ├── index.html
│   │   ├── main.ts
│   │   └── styles.css
│   ├── angular.json
│   └── package.json
│
├── server/                     # Express Backend Application (TypeScript)
│   ├── src/
│   │   ├── config/             # Environment & configuration loaders
│   │   ├── controllers/        # Request handling & HTTP responses
│   │   ├── middlewares/        # Custom middlewares (logger, errorHandler, auth)
│   │   ├── models/             # Database schemas / models
│   │   ├── routes/             # API routes (/api/health, etc.)
│   │   ├── services/           # Business logic layer
│   │   ├── utils/              # Helper utilities
│   │   ├── app.ts              # Express application setup
│   │   └── server.ts           # Server bootstrap and listener
│   ├── .env                    # Environment variables
│   ├── tsconfig.json
│   └── package.json
│
├── shared/                     # Shared TypeScript interfaces & types
│   └── models/
│       └── index.ts
│
├── package.json                # Root monorepo orchestration
└── README.md
```

---

## 🚀 Getting Started

### 1. Run Both Frontend and Backend Concurrently

From the root directory:

```bash
npm run dev
```

- **Frontend:** [http://localhost:4200](http://localhost:4200)
- **Backend API:** [http://localhost:5000](http://localhost:5000)
- **Health Check Endpoint:** [http://localhost:5000/api/health](http://localhost:5000/api/health)

---

## 🛠 Available Root Commands

| Command | Description |
|---|---|
| `npm run dev` | Runs both the client and server concurrently with colored logs |
| `npm run dev:client` | Starts only the Angular frontend (`port 4200`) |
| `npm run dev:server` | Starts only the Express backend with auto-reload (`port 5000`) |
| `npm run build` | Builds both the backend and frontend for production |
| `npm run install:all`| Installs dependencies across root, server, and client |

---

## 🔌 Connecting Frontend to Backend

- The Angular client is pre-configured with `provideHttpClient()` and a global `errorInterceptor`.
- See [api.service.ts](file:///client/src/app/core/services/api.service.ts) for an example service calling the backend API.
- Environment variables for API URLs are configured in [environment.development.ts](file:///client/src/environments/environment.development.ts).

## 🎓 Student Portal

Students can select **Student** on the registration page. New accounts require administrator approval before they can sign in to the protected `/student` portal. Active students can:

- Review their dashboard, courses, upcoming deadlines, and released grades.
- Open published course materials and mark lessons complete.
- Upload assignment files and submit multiple attempts when permitted.
- Take timed quizzes with saved answers.
- Track course completion, assessment grades, and weekly learning activity.
