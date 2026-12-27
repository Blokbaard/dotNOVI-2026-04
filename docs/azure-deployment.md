# Les 5 – Azure Deployment – Ronde 2

## 1. Architectuur

De dotNOVI-applicatie maakt gebruik van GitHub Actions,
Azure Container Registry (ACR) en Azure Container Apps (ACA).

De CI/CD-pipeline bestaat uit de volgende onderdelen:

1. Code push naar GitHub.
2. Uitvoeren van ESLint en Jest-tests.
3. Controleren van de Docker-build.
4. Authenticatie bij Azure via OIDC.
5. Docker-image bouwen met de volledige commit-SHA.
6. Docker-image publiceren naar de private ACR.
7. Bestaande Azure Container App bijwerken.
8. Deployment automatisch verifiëren via HTTPS.

## 2. Azure-infrastructuur

| Onderdeel | Configuratie |
|---|---|
| Resource Group | rg-dotnovi-lab |
| Regio applicatie | North Europe |
| Container Registry | acrdotnoviblokbaard |
| Registry SKU | Basic |
| Autorisatiemodel | RBAC Registry Permissions |
| Registry admin | Uitgeschakeld (geverifieerd via Azure CLI) |
| Container App | ca-dotnovi-lab |
| Container Environment | cae-dotnovi-lab |
| Workload profile | Consumption |
| CPU | 0.25 vCPU |
| Geheugen | 0.5 GiB |
| Min replicas | 0 |
| Max replicas | 1 |
| Target port | 3000 |
| Revision mode | Single |

De registry-SKU, adminstatus, CPU, geheugen, schaalgrenzen, workload profile en revision mode zijn gecontroleerd via Azure CLI.

Het Consumption-model en de ingestelde schaalgrenzen
beperken het resourcegebruik. De Basic ACR is voldoende
voor deze oefenomgeving.

## 3. Identiteiten en toegangsrechten

| Identiteit | Doel | Azure-rol | Scope | Waarom is deze rol nodig? |
|---|---|---|---|---|
| id-github-dotnovi | Images publiceren | AcrPush | ACR | Docker-images publiceren naar de eigen registry. |
| id-github-dotnovi | Registryconfiguratie uitlezen | Container Registry Configuration Reader and Data Access Configuration Reader | ACR | Registrygegevens uitlezen voor de ACR-login. |
| id-github-dotnovi | Applicatie bijwerken | Container Apps Contributor | Resource Group | Bestaande Container Apps binnen de oefenomgeving beheren. |
| id-github-dotnovi | Resources uitlezen | Reader | Resource Group | Azure-resourcegegevens binnen de oefenomgeving uitlezen. |
| System-assigned identity van ca-dotnovi-lab | Images ophalen | AcrPull | ACR | Private images ophalen zonder registrywachtwoorden. |

De GitHub Actions-identity gebruikt OpenID Connect (OIDC).
Hierdoor hoeft geen langdurig client secret in de
GitHub Actions-workflow te worden opgeslagen.

De Container App krijgt een eigen system-assigned managed
identity. Hierdoor blijven publicatie en het ophalen van
images gescheiden.

De toegewezen rollen zijn gecontroleerd via Azure IAM.
De ACR-rollen zijn beperkt tot de eigen Container Registry.
De Reader- en Container Apps Contributor-rollen zijn
beperkt tot de Resource Group van de oefenomgeving.

Verdere beperking van deze rollen is een mogelijke
securityverbetering. De huidige configuratie is functioneel
geverifieerd, maar niet bewezen minimaal noodzakelijk.

## 4. Herleidbaarheid van deployments

De volledige Git-commit-SHA wordt gebruikt als Docker-image-tag.

Deze SHA wordt tijdens de deployment ook beschikbaar
gemaakt via de environment variable APP_COMMIT_SHA.

De applicatie retourneert deze waarde via /version.

Hierdoor kunnen de GitHub Actions-run, de gepubliceerde
Docker-image en de draaiende applicatie met elkaar
worden vergeleken.

### Deploymentbewijs

| Controle | Deployment 1 | Deployment 2 |
|---|---|---|
| Commit-SHA | 4837fe88b3260aefa255f4dd989d111735ea64da | d32e43af6cf3e8a48959341c68c925e2aaf56f1f |
| Image-tag in ACR | 4837fe88b3260aefa255f4dd989d111735ea64da | d32e43af6cf3e8a48959341c68c925e2aaf56f1f |
| /version | SHA match | SHA match |
| GitHub Actions-run | #22 - Success | #25 - Success |
| Actieve revisie | Succesvol gedeployed | 0000002 (later vervangen) |
| /health/live | HTTP 200 | HTTP 200 |

### Health checks

Het endpoint /health/live controleert of de applicatie
actief is.

Het endpoint /health/ready kan HTTP 503 retourneren
omdat PostgreSQL nog niet is geconfigureerd, terwijl
de container en de HTTP-service correct functioneren.

## 5. Fouten en blokkeringen

### 5.1 Falende CI-controle

Op 27 december 2026 is bewust een falende CI-test
uitgevoerd om deployment protection te controleren.

- Falende commit: `41446bf`
- Node.js 18, 20 en 24: CI-controles mislukt.
- Build-job: overgeslagen.
- Publish-job: overgeslagen.
- Azure bleef de vorige succesvolle commit draaien:
  `d32e43af6cf3e8a48959341c68c925e2aaf56f1f`
- De applicatie bleef bereikbaar.
- /health/live bleef HTTP 200 retourneren.

Hiermee is aangetoond dat een falende CI-controle
voorkomt dat de betreffende code naar Azure wordt gedeployed.

#### Herstel

De bewust falende commit is teruggedraaid met git revert.

- Herstelcommit: `dad019a8367f2045c42427768bc5910ce65ef20c`
- GitHub Actions-run: #27.
- Resultaat: Success.
- Totale doorlooptijd: 2 minuten en 25 seconden.
- Alle tests, build en publish succesvol.
- Lokale commit-SHA en Azure /version komen overeen.
- Git working tree clean.

De pipeline functioneert na het herstel weer correct.

### 5.2 Revisiestatus en logging

De Azure-infrastructuur is op 27 december 2026
gecontroleerd via Azure Cloud Shell.

| Controle | Resultaat |
|---|---|
| Registry admin | False |
| Actieve revisie | ca-dotnovi-lab--0000003 |
| Health state | Healthy |
| Provisioning state | Provisioned |
| Traffic weight | 100% |
| Actieve replicas tijdens controle | 1 |
| Image-tag | dad019a8367f2045c42427768bc5910ce65ef20c |
| Aantal aangetroffen SHA-tags | 3 |

#### Console logs

De applicatie luistert op TCP-poort 3000.
De logs bevestigen dat DATABASE_URL ontbreekt.

Hierdoor is PostgreSQL niet beschikbaar en retourneert
/health/ready HTTP 503. De HTTP-service blijft actief
en /health/live retourneert HTTP 200.

De databasefunctionaliteit valt buiten de afgeronde
deploymentverificatie en moet nog worden ingericht.

#### System logs

De system logs bevestigen:

- Successfully pulled image.
- ContainerCreated.
- ContainerStarted.
- Stoppen van KEDA-monitoring voor de vorige revisie.
- Verwijderen van het oude KEDA ScaledObject.

De KEDA-waarschuwing heeft betrekking op revisie
0000002 en niet op de actieve revisie 0000003.

De juiste SHA-tagged Docker-image is succesvol
opgehaald uit de private Azure Container Registry.

### 5.3 Foutscenario – Verkeerde target port

#### Verwachte fout

De Node.js-applicatie luistert op TCP-poort 3000.
Wanneer Azure Container Apps het inkomende verkeer
doorstuurt naar poort 80, kan de applicatie
onbereikbaar worden.

Wanneer ook de health probes naar de verkeerde poort
verwijzen, kunnen startup probes mislukken en kan de
nieuwe revisie problemen ondervinden bij activatie.

#### Onderzoek

Als eerste controleer ik:

- Networking > Ingress > Target port.
- De geconfigureerde containerpoort.
- De Startup-, Liveness- en Readiness-probes.
- De status van de actieve revisie.
- De Azure system logs en console logs.

#### Bevestigen van de oorzaak

Ik vergelijk de poort waarop de applicatie volgens
de console logs en applicatieconfiguratie luistert
met de ingress target port en de probe-instellingen.

Een verschil tussen deze poorten ondersteunt de diagnose.
Daarnaast controleer ik of de applicatie daadwerkelijk
is gestart en er geen image-pullproblemen aanwezig zijn.

#### Oplossing

Ik wijzig de ingress target port naar 3000 en controleer
of alle drie de TCP-health-probes eveneens poort 3000
gebruiken.

Vervolgens controleer ik de nieuwe revisie en test ik
via HTTPS of /health/live HTTP 200 retourneert.

#### Bron

Microsoft Learn:
https://learn.microsoft.com/en-us/azure/container-apps/troubleshoot-target-port-settings


## 6. Eindconclusie

De CI/CD-pipeline is functioneel geverifieerd.

- Automatische tests en codekwaliteitscontroles.
- Automatische Docker-build.
- Azure-authenticatie via OIDC.
- Publicatie naar een private Container Registry.
- Image pull via managed identity.
- Automatische deployment naar Azure Container Apps.
- Herleidbaarheid via volledige Git-commit-SHA.
- Automatische verificatie van versie en liveness.
- Bescherming tegen deployment bij falende CI.
- Succesvol herstel via git revert.
- Controle van revisies en Azure-logging.

De deploymentfunctionaliteit is succesvol aangetoond.

Openstaand aandachtspunt: PostgreSQL is nog niet
geconfigureerd. De volledige databasefunctionaliteit
is daarom nog niet operationeel.

Het beschreven target-port-foutscenario is een
theoretisch troubleshootingscenario en is niet
daadwerkelijk opgewekt tijdens deze eindcontrole.
