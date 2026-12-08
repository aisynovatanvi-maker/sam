UPDATE notifications
   SET message = 'Inspection #151 for Kopar Khairane has been submitted by Test Auditor. You can now review the inspection details and report.',
       is_read = 0,
       read_at = NULL
 WHERE dedupe_key = 'inspection-submitted:151:2:client:1128'
   AND user_id = 1128
   AND notification_type = 'inspection_submitted_client'
   AND related_type = 'inspection'
   AND related_id = 151;
