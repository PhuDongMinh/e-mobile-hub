# Demo Accounts

The MVP includes exactly four demo accounts for local testing and role verification.

## Accounts

| Role | Username | Notes |
| --- | --- | --- |
| student | `student` | Browser-based student flow |
| system_operator | `system_operator` | Network operations view |
| hub_operator | `hub_operator` | Assigned hub operations |
| maintenance | `maintenance` | Maintenance task access |

## Login behavior

The demo auth route accepts a role value and returns the matching seeded user record. It is intentionally simple and does not implement real password validation or persistence.

Example request:

```json
{
  "role": "student"
}
```

Example response:

```json
{
  "success": true,
  "user": {
    "id": "user-student-1",
    "role": "student",
    "name": "Student Demo"
  }
}
```
