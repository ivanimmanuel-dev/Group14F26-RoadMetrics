# Recording work verification

PR #5 implements foreground recording, finalization, interruption recovery and reading validation. The existing cloud save service retains completed trips and retries.

| Work | Verification |
| --- | --- |
| AB#19, AB#44, AB#45 | A stable session receives timestamped, ordered GPS readings. Repeated Start and denied permission are covered by automated tests; Android received six readings in eight seconds after removing the distance filter. |
| AB#46, AB#50 | Automated checks cover permission loss, startup errors, repeated taps and subscription cleanup. Ivan confirmed background interruption and resume on his phone. Phone permission-revocation and process-termination checks remain additional device coverage. |
| AB#20, AB#48, AB#49, AB#51 | Automated checks cover stopping before finalization, repeated End, empty and partial recordings, timestamps, source units and interruption markers. Phone recording reaches the saved trip details. |
| AB#47 | Home retains the selected driver and displays elapsed time, reading count, recording state and appropriate controls. Home tests and the phone recording flow pass. |
| AB#56 | Pending-store tests cover offline drafts, reopening and lost acknowledgements. Live database checks preserve one trip and reading set. The earlier Android offline/retry check passed. |
| AB#21, AB#57 | Live tests verify recorder-to-database field preservation. The final restart/reopen comparison of an actual GPS phone trip remains outstanding. |
| AB#27, AB#38 | Quality and checkpoint recovery are implemented and covered by automated tests. Their later-sprint acceptance and additional device checks remain separate. |

Validation on November 8: 87 Node tests, 19 Jest tests, TypeScript and lint passed. The applied interruption migration also passed 73 live assertions with two authenticated accounts. See [recording-validation.md](recording-validation.md) for the phone observations and remaining checks.
