# Administrátorský panel

Panel je dostupný na `https://michalzeidler.github.io/zasedak/admin/` po přihlášení. Ověření role a všechny privilegované operace probíhají v Supabase Edge Function; nikdy nevkládejte service-role klíč do webové aplikace.

## Nasazení

1. Spusťte `supabase/migrations/20261122000000_admin_profiles.sql` v Supabase SQL Editoru (nebo nasazujte migrace přes Supabase CLI). Je idempotentní a zachová existující role; přiřazený admin zůstane adminem.
   Pro databázová oprávnění Edge Function spusťte také `supabase/migrations/20261205000000_admin_service_role_grants.sql` po vytvoření tabulek.
2. Nasaďte `supabase/functions/admin-api/index.ts` jako Edge Function `admin-api` přes Supabase CLI nebo Dashboard. Vypněte vestavěné JWT ověření funkce pouze tehdy, pokud funkce nemůže sama ověřovat Bearer token; tato implementace ověřuje token přes `auth.getUser()` a roli přes databázový profil.
3. V secrets funkce nastavte `APP_SITE_URL=https://michalzeidler.github.io/zasedak`. Supabase automaticky poskytuje `SUPABASE_URL`, `SUPABASE_ANON_KEY` a `SUPABASE_SERVICE_ROLE_KEY`.
4. Zveřejněte GitHub Pages z větve obsahující soubory `admin/`, `reset-password/` a Edge Function. Edge Function se nenasazuje automaticky pouhým propojením GitHub repozitáře; nasazení proveďte přes Supabase CLI/Dashboard.

Panel umožňuje přehled účtů a tříd, pozvánky, změnu role, smazání účtu či třídy, převod třídy na jiný účet, otevření cizí třídy v hlavní aplikaci a odeslání odkazu pro změnu hesla. Administrátor může také nastavit uživateli nové heslo; v administraci se nezobrazuje ani neukládá a Supabase uchovává pouze jeho zabezpečený otisk. Sdělte ho uživateli bezpečným způsobem.

Otevření cizí třídy používá parametr `adminClass` a privilegované operace hlavní aplikace procházejí funkcí `admin-api`, která při každém požadavku ověřuje přihlášení i roli administrátora. Po změně `supabase/functions/admin-api/index.ts` je nutné funkci znovu nasadit přes Supabase CLI nebo Dashboard; samotné zveřejnění GitHub Pages změny Edge Function nenasadí.

Stránka Šablony (`/sablony/`) je zatím prázdná a její obsah i odkaz v nabídce se zobrazují pouze po ověření role administrátora. GitHub Pages však poskytuje statické soubory veřejně; případná budoucí data a operace šablon musí být navíc chráněny na serveru pomocí RLS nebo administrátorské Edge Function.
