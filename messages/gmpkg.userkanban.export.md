# summary

Export GM - User Kanban Boards

# description

Writes one file per User Kanban Board, <directory>/userkanbans/<Developer Name>.json, in the same format as User Grid files. Select the records with --name, --query or both. Without either, every User Kanban Board is exported.

# flags.targetOrg.summary

Target org username/alias

# flags.name.summary

',' List of Developer Names of GM - User Kanban Boards.

# flags.query.summary

SOQL query returning the Ids of the GM - User Kanban Boards to export.

# flags.directory.summary

Export output directory.

# flags.orgApiVersion.summary

Salesforce API Version

# examples

- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -n "Opportunity_Pipeline_Kanban"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -q "Select Id From gmpkg__xUser_Kanban__c Where gmpkg__Object_Name__c = 'Opportunity'"
