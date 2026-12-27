SET XACT_ABORT ON;

BEGIN TRY
    BEGIN TRANSACTION;

    IF OBJECT_ID(N'dbo.CF_FinanceAccountTypes', N'U') IS NULL
        EXEC sys.sp_executesql N'
            CREATE TABLE dbo.CF_FinanceAccountTypes (
                AccountTypeId INT IDENTITY(1,1) NOT NULL
                    CONSTRAINT PK_CF_FinanceAccountTypes PRIMARY KEY,
                ClientId UNIQUEIDENTIFIER NOT NULL
                    CONSTRAINT UQ_CF_FinanceAccountTypes_ClientId UNIQUE,
                OwnerUserId INT NOT NULL,
                Name NVARCHAR(100) NOT NULL,
                CreatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceAccountTypes_CreatedAt DEFAULT SYSUTCDATETIME(),
                UpdatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceAccountTypes_UpdatedAt DEFAULT SYSUTCDATETIME(),
                DeletedAt DATETIME2(3) NULL,
                Version ROWVERSION NOT NULL,
                CONSTRAINT FK_CF_FinanceAccountTypes_User
                    FOREIGN KEY (OwnerUserId) REFERENCES dbo.BnkUsers (UserId)
            );';

    IF COL_LENGTH(N'dbo.CF_FinanceAccounts', N'AccountTypeName') IS NULL
        EXEC sys.sp_executesql N'
            ALTER TABLE dbo.CF_FinanceAccounts
            ADD AccountTypeName NVARCHAR(100) NULL;';

    IF NOT EXISTS (
        SELECT 1 FROM sys.foreign_keys
        WHERE name = N'FK_CF_FinanceAccounts_AccountType'
          AND parent_object_id = OBJECT_ID(N'dbo.CF_FinanceAccounts')
    )
        EXEC sys.sp_executesql N'
            ALTER TABLE dbo.CF_FinanceAccounts
            ADD CONSTRAINT FK_CF_FinanceAccounts_AccountType
                FOREIGN KEY (AccountTypeId)
                REFERENCES dbo.CF_FinanceAccountTypes (AccountTypeId);';

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceAccountTypes')
          AND name = N'UX_CF_FinanceAccountTypes_Owner_Name_Active'
    )
        EXEC sys.sp_executesql N'
            CREATE UNIQUE INDEX UX_CF_FinanceAccountTypes_Owner_Name_Active
                ON dbo.CF_FinanceAccountTypes (OwnerUserId, Name)
                WHERE DeletedAt IS NULL;';

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceAccountTypes')
          AND name = N'IX_CF_FinanceAccountTypes_Owner_Version'
    )
        EXEC sys.sp_executesql N'
            CREATE INDEX IX_CF_FinanceAccountTypes_Owner_Version
                ON dbo.CF_FinanceAccountTypes (OwnerUserId, Version)
                INCLUDE (DeletedAt);';

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceAccounts')
          AND name = N'IX_CF_FinanceAccounts_AccountType'
    )
        EXEC sys.sp_executesql N'
            CREATE INDEX IX_CF_FinanceAccounts_AccountType
                ON dbo.CF_FinanceAccounts (AccountTypeId)
                WHERE AccountTypeId IS NOT NULL;';

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0
        ROLLBACK TRANSACTION;
    THROW;
END CATCH;
