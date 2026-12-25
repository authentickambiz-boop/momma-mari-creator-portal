-- Split AuthenticKam's creator login from the agency admin inbox.
-- Live rows currently use authentickambiz@gmail.com after 0004. That address
-- belongs on ADMIN_EMAILS as admin. The creator sign-in is authentickam@gmail.com.
-- Skip if the row already has a custom email, or if the Gmail already belongs
-- to another creator.

UPDATE creators
SET email = 'authentickam@gmail.com'
WHERE id = 'authentickam'
  AND lower(email) IN ('authentickam@example.com', 'authentickambiz@gmail.com')
  AND NOT EXISTS (
    SELECT 1 FROM creators AS other
    WHERE lower(other.email) = 'authentickam@gmail.com'
      AND other.id != 'authentickam'
  );
