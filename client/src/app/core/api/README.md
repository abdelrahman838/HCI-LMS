# Admin API — backend handoff

The admin pages never call `HttpClient` directly. They depend on the abstract
`AdminApi` class (`admin-api.ts`), which has two implementations:

| Implementation | File | Used when |
| --- | --- | --- |
| `MockAdminApi` | `mock/mock-admin-api.ts` | `useMockApi: true` (current default) |
| `HttpAdminApi` | `http-admin-api.ts` | `useMockApi: false` |

## Switching to the real backend

1. Implement the endpoints below on the server (paths come from the Figma dev specs AD1–AD6).
2. If any path differs, change it in **`admin-endpoints.ts`** — it is the only place URLs live.
3. Set `useMockApi: false` in `src/environments/environment*.ts`.
4. Delete the `mock/` folder when it is no longer needed.

All request/response types are in `src/app/core/models/admin.models.ts`.

## Error format

On failure, return a non-2xx status with this body, so the UI can show the message next to the right field:

```json
{ "message": "Course code CS201 is already used.", "field": "code" }
```

`field` is optional. Used values: `email` and `role` (users), and `code`, `instructorId`, `capacity` and `status` (courses).

## Endpoints

### Dashboard (AD1)
| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/api/admin/dashboard` | — | `DashboardData` |

### Users (AD2 / AD3)
| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/api/admin/users?role=&status=&q=&joined=7d\|30d\|365d&year=&program=&notEnrolledIn=&page=&limit=` | — | `UserListResponse` (page + `counts` for the tabs) |
| GET | `/api/admin/users/:id` | — | `UserDetail` (user + enrollments + activity) |
| POST | `/api/admin/users` | `{ name, email, role }` | `AdminUser` (status `active`, sends invite email) |
| PATCH | `/api/admin/users/:id` | `{ name?, email?, role? }` | `AdminUser` |
| PATCH | `/api/admin/users/:id` | `{ status, reason? }` | `AdminUser` (approve / reject / deactivate / reactivate) |
| POST | `/api/admin/users/:id/reset-password` | `{}` | `204` |
| DELETE | `/api/admin/users/:id` | — | `204` |

Bulk actions call the single-user endpoints once per selected user.

Rules the server should enforce (the mock already does):
- Admins can't deactivate or delete themselves, or change their own role.
- The last active admin can't be removed.
- Email must be unique (`409`, `field: "email"`).
- Without a `status` filter, `rejected` users are left out of the results.

### Courses (AD4 / AD5)
| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/api/admin/courses?status=&q=&category=&instructorId=&page=&limit=` | — | `CourseListResponse` (page + `counts`) |
| GET | `/api/admin/courses/:id` | — | `Course` |
| POST | `/api/admin/courses` | `CoursePayload` | `Course` |
| PUT | `/api/admin/courses/:id` | `CoursePayload` | `Course` |
| POST | `/api/admin/courses/:id/archive` | `{}` | `Course` |
| POST | `/api/admin/courses/:id/restore` | `{}` | `Course` |
| POST | `/api/admin/courses/:id/duplicate` | `{}` | `Course` (draft copy) |
| DELETE | `/api/admin/courses/:id` | — | `204` |

`CoursePayload` is sent as JSON. When a cover image is attached it is sent as
`multipart/form-data`, with the image in the `coverImage` field (JPG/PNG, ≤ 5 MB).

Rules:
- `code` must be unique (`409`, `field: "code"`).
- Publishing requires `instructorId` (`422`).
- `capacity` can't be lower than the current enrollment count.
- Archiving is blocked while `hasOpenAssessment` is true (`409`).
- Delete is only allowed when there are no enrollments.

### Enrollments (AD6)
| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/api/admin/courses/:id/enrollments?q=&page=&limit=` | — | `Paginated<Enrollment>` |
| POST | `/api/admin/courses/:id/enrollments` | `{ studentIds: string[] }` | `EnrollResult` (`{ enrolled, course }`) |
| DELETE | `/api/admin/courses/:id/enrollments/:studentId` | — | `204` |
| POST | `/api/admin/courses/:id/enrollments/import-preview` | `{ identifiers: string[] }` | `ImportPreview` |

Rules:
- Only active students can be enrolled.
- Requests can't exceed the course capacity (`409`).
- Archived courses reject new enrollments (`409`).

## Endpoints added beyond the Figma spec

These weren't in the dev specs but the UI needs them:
- `counts` on the users and courses list responses (tab and stat-card numbers).
- `GET /users/:id` (profile drawer).
- `POST /users/:id/reset-password`.
- `/courses/:id/restore`, `/courses/:id/duplicate`, `DELETE /courses/:id`.
- `/enrollments/import-preview`.
- Query filters `year`, `program` and `notEnrolledIn` on the users list.

## Not wired yet
- Auth: `SessionService` hard-codes the signed-in admin (`a-1`, Nada Reda). Replace it with the real user once auth exists.
- The Profile, Settings, Log out and Notifications buttons only show a "not available yet" toast.
