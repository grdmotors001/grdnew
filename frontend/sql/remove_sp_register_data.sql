-- OPTIONAL: GRD Supabase me galat import hua purana SP Register data saaf karne ke liye.
-- Sirf purani import tables khali hoti hain. Live Old Rickshaw Inventory / Vouchers / Sales ko nahi chhedta.
-- Pehle backup le lena.
TRUNCATE TABLE sp_register;
TRUNCATE TABLE sp_register_import;
-- repo_register (REPO sheet ki purani import) agar GRD me galat gayi ho to hi ye line chalao:
-- TRUNCATE TABLE repo_register;
