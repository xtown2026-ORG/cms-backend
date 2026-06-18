// import { DataTypes } from 'sequelize';
// import sequelize from '../config/database.js';

// const Employee = sequelize.define(
//   'Employee',
//   {
//     id: {
//       type: DataTypes.STRING(36),
//       primaryKey: true
//     },

//     // Excel: "Emp Id no"
//     EmpIdno: {
//       type: DataTypes.STRING(50),
//       allowNull: false,
//       unique: true,
//       field: 'EmpIdno'
//     },

//     // Excel: "Name"
//     Name: {
//       type: DataTypes.STRING(300),
//       allowNull: true,
//       field: 'Name'
//     },

//     // Excel: "Division / Unit"
//     DivisionUnit: {
//       type: DataTypes.STRING(200),
//       allowNull: true,
//       field: 'DivisionUnit'
//     },

//     // Excel: "Personal Email Address"
//     PersonalEmailAddress: {
//       type: DataTypes.STRING(200),
//       allowNull: true,
//       field: 'PersonalEmailAddress'
//     },

//     // Excel: "Curent Address"
//     CurentAddress: {
//       type: DataTypes.STRING(500),
//       allowNull: true,
//       field: 'CurentAddress'
//     },

//     // Excel: "Residence Postal Code"
//     ResidencePostalCode: {
//       type: DataTypes.STRING(20),
//       allowNull: true,
//       field: 'ResidencePostalCode'
//     },

//     // Excel: "Residence - Landline"
//     ResidenceLandline: {
//       type: DataTypes.STRING(50),
//       allowNull: true,
//       field: 'ResidenceLandline'
//     },

//     // System fields
//     password: {
//       type: DataTypes.STRING(255),
//       allowNull: true
//     },

//     is_active: {
//       type: DataTypes.TINYINT(1),
//       defaultValue: 1
//     },

//     status: {
//       type: DataTypes.SMALLINT,
//       defaultValue: 1
//     },

//     deleted: {
//       type: DataTypes.TINYINT(1),
//       defaultValue: 0
//     },

//     del_tag: {
//       type: DataTypes.INTEGER,
//       defaultValue: 0
//     }
//   },
//   {
//     tableName: 'employee',
//     timestamps: false,
//     indexes: [
//       {
//         unique: true,
//         fields: ['EmpIdno'],
//         name: 'unique_EmpIdno_idx'
//       }
//     ]
//   }
// );

// export default Employee;



import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const Employee = sequelize.define(
  'Employee',
  {
    id: {
      type: DataTypes.STRING(36),
      primaryKey: true
    },

    EmpIdno: {
      type: DataTypes.STRING(50),
      allowNull: false,
    },

    Name: {
      type: DataTypes.STRING(300)
    },

    DivisionUnit: {
      type: DataTypes.STRING(200)
    },

    PersonalEmailAddress: {
      type: DataTypes.STRING(200)
    },

    CurentAddress: {
      type: DataTypes.STRING(500)
    },

    ResidencePostalCode: {
      type: DataTypes.STRING(20)
    },

    ResidenceLandline: {
      type: DataTypes.STRING(50)
    },

    password: {
      type: DataTypes.STRING(255),
      defaultValue: ''
    },

    is_active: {
      type: DataTypes.TINYINT(1),
      defaultValue: 1
    },

    status: {
      type: DataTypes.SMALLINT,
      defaultValue: 1
    },

    deleted: {
      type: DataTypes.TINYINT(1),
      defaultValue: 0
    },

    del_tag: {
      type: DataTypes.INTEGER,
      defaultValue: 0
    }
  },
  {
    tableName: 'employee',
    timestamps: false
  }
);

export default Employee;
