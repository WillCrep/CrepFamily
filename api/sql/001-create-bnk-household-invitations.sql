SET XACT_ABORT ON;
GO

IF OBJECT_ID(N'dbo.BnkHouseholdInvitations', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.BnkHouseholdInvitations (
        InvitationId UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT DF_BnkHouseholdInvitations_InvitationId DEFAULT NEWSEQUENTIALID(),
        HouseholdId INT NOT NULL,
        CreatedByUserId INT NOT NULL,
        CodeHash VARBINARY(32) NOT NULL,
        ExpiresAt DATETIME2(0) NOT NULL,
        MaxUses INT NOT NULL,
        UseCount INT NOT NULL
            CONSTRAINT DF_BnkHouseholdInvitations_UseCount DEFAULT 0,
        CreatedAt DATETIME2(0) NOT NULL
            CONSTRAINT DF_BnkHouseholdInvitations_CreatedAt DEFAULT SYSUTCDATETIME(),
        RevokedAt DATETIME2(0) NULL,
        CONSTRAINT PK_BnkHouseholdInvitations PRIMARY KEY (InvitationId),
        CONSTRAINT UQ_BnkHouseholdInvitations_CodeHash UNIQUE (CodeHash),
        CONSTRAINT FK_BnkHouseholdInvitations_Household
            FOREIGN KEY (HouseholdId) REFERENCES dbo.BnkHouseholds (HouseholdId),
        CONSTRAINT FK_BnkHouseholdInvitations_CreatedBy
            FOREIGN KEY (CreatedByUserId) REFERENCES dbo.BnkUsers (UserId),
        CONSTRAINT CK_BnkHouseholdInvitations_UseLimits CHECK (
            MaxUses BETWEEN 1 AND 50 AND UseCount BETWEEN 0 AND MaxUses
        )
    );
END;
GO
