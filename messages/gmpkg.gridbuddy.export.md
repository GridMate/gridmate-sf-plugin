# summary

Export GridBuddy grids

# description

Writes one JSON file per GridBuddy grid definition (`GBLite__GridBuddySettings__c` with `GBLite__Default_Definition__c` = true) to <directory>/gridbuddy/<grid name>.json. Each file holds the parsed definition, the saved filters of every user of that grid (kept for reference; "sf gmpkg gridbuddy migrate" doesn't convert them), and the `GBLite__GB_Global_Meta__c` records its actions reference.

Without --name or --query, every grid is exported. One definition is exported per grid name. When several definitions of a grid are marked default, the one whose Id --query returns is exported, otherwise the highest Grid_Version; the others are listed in a warning.

Convert the files with "sf gmpkg gridbuddy migrate".

# flags.targetOrg.summary

Target org username/alias

# flags.name.summary

',' List of GridBuddy grid names (GBLite__Grid_Name__c).

# flags.query.summary

SOQL query on GBLite__GridBuddySettings__c that selects the grids to export (definitions or user records). It must return Id. A definition it returns is the one exported when its grid has several default definitions.

# flags.directory.summary

Export output directory.

# flags.orgApiVersion.summary

Salesforce API Version

# examples

- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/gridbuddy/export"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/gridbuddy/export" -n "Accounts,Deliverables-Deliveries"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/gridbuddy/export" -q "SELECT Id FROM GBLite__GridBuddySettings__c WHERE GBLite__Default_Definition__c = true AND LastModifiedDate = LAST_N_DAYS:365"
