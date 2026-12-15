-- 025 : budget prévu par projet (facultatif), affiché dans le Tableau de bord.
-- Seul l'administrateur le modifie (politique projets_admin existante) ; tout membre du projet le lit.
alter table public.projets add column if not exists budget numeric(14,2) check (budget is null or budget > 0);
